"""Pinned local audio generation worker. JSON request on stdin; no credentials on disk."""

import argparse
import json
import math
import os
from pathlib import Path

MODELS = {
    "qwen_06": (
        "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice",
        "85e237c12c027371202489a0ec509ded67b5e4b5",
        "preset",
    ),
    "qwen_clone_06": (
        "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
        "5d83992436eae1d760afd27aff78a71d676296fc",
        "clone",
    ),
    "qwen_17": (
        "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice",
        "0c0e3051f131929182e2c023b9537f8b1c68adfe",
        "preset",
    ),
    "qwen_clone_17": (
        "Qwen/Qwen3-TTS-12Hz-1.7B-Base",
        "fd4b254389122332181a7c3db7f27e918eec64e3",
        "clone",
    ),
    "qwen_design": (
        "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
        "5ecdb67327fd37bb2e042aab12ff7391903235d3",
        "design",
    ),
    "stable_audio": (
        "stabilityai/stable-audio-open-small",
        "ea2772170fc06f80dfd02bea6e57a44d9d4bc9d3",
        "effects",
    ),
}
LANGUAGES = [
    "Auto",
    "Chinese",
    "English",
    "Japanese",
    "Korean",
    "German",
    "French",
    "Russian",
    "Portuguese",
    "Spanish",
    "Italian",
]
SPEAKERS = [
    "Ryan",
    "Aiden",
    "Vivian",
    "Serena",
    "Uncle_Fu",
    "Dylan",
    "Eric",
    "Ono_Anna",
    "Sohee",
]


def validate(request, variant):
    if variant not in MODELS:
        raise ValueError("Unknown audio model.")
    kind = MODELS[variant][2]
    text = request.get("prompt", "").strip()
    if not text or len(text) > 4000:
        raise ValueError("Enter a prompt of 1–4000 characters.")
    if kind == "effects":
        seconds = float(request.get("duration", 5))
        if not math.isfinite(seconds) or not 1 <= seconds <= 11:
            raise ValueError("Sound effects must be between 1 and 11 seconds.")
        if request.get("variations", 1) not in [1, 2, 3, 4]:
            raise ValueError("Choose between one and four takes.")
    else:
        if request.get("language", "English") not in LANGUAGES:
            raise ValueError("Unsupported speech language.")
        if kind == "preset" and request.get("speaker", "Ryan") not in SPEAKERS:
            raise ValueError("Unsupported preset voice.")
        if variant == "qwen_06" and request.get("instruction", "").strip():
            raise ValueError(
                "Voice instructions need the 1.7B CustomVoice model. Choose it in Settings."
            )
        if kind == "design" and not request.get("instruction", "").strip():
            raise ValueError("Describe the voice using the person button.")
        if kind == "clone":
            if (
                not Path(request.get("referencePath", "")).is_file()
                or not request.get("referenceText", "").strip()
            ):
                raise ValueError(
                    "Choose reference audio and enter its spoken transcript."
                )
        for field, low, high in [
            ("temperature", 0.1, 2),
            ("topP", 0.1, 1),
            ("repetitionPenalty", 1, 2),
        ]:
            value = request.get(field)
            if value is not None and (
                not math.isfinite(float(value)) or not low <= float(value) <= high
            ):
                raise ValueError(f"{field} must be between {low} and {high}.")
    seed = request.get("seed")
    if seed is not None and (not isinstance(seed, int) or not 0 <= seed <= 2**32 - 1):
        raise ValueError("Seed must be an integer between 0 and 4294967295.")
    return kind


def progress(message):
    print(message, flush=True)


def reuse_snapshot(source, target):
    import shutil

    def link(src, dst):
        if Path(dst).exists():
            return str(dst)
        try:
            os.link(Path(src).resolve(), dst)
        except OSError:
            shutil.copy2(src, dst)
        return str(dst)

    shutil.copytree(source, target, copy_function=link, dirs_exist_ok=True)


def speech_chunks(text, limit=80):
    chunks = []
    while text:
        if len(text) <= limit:
            chunks.append(text)
            break
        cut = max(
            text.rfind(mark, 0, limit + 1)
            for mark in [". ", "! ", "? ", "。", "！", "？", " "]
        )
        cut = cut + 1 if cut > 0 else limit
        chunks.append(text[:cut].strip())
        text = text[cut:].strip()
    return chunks


def setup(root, variant):
    from huggingface_hub import snapshot_download

    repo, revision, kind = MODELS[variant]
    folder = root / "models"
    cache = snapshot_download(
        repo,
        revision=revision,
        allow_patterns=["*.json", "*.txt", "*.safetensors", "speech_tokenizer/*"],
    )
    reuse_snapshot(Path(cache), folder)
    if kind == "effects":
        cache = snapshot_download(
            "google-t5/t5-base",
            revision="a9723ea7f1b39c1eae772870f3b547bf6ef7e6c1",
            allow_patterns=[
                "config.json",
                "model.safetensors",
                "spiece.model",
                "tokenizer.json",
            ],
        )
        reuse_snapshot(Path(cache), root / "t5")
    (root / "model-revision.json").write_text(
        json.dumps({"model": repo, "revision": revision})
    )


def check(root, variant):
    import torch
    from safetensors import safe_open

    repo, revision, kind = MODELS[variant]
    if not torch.cuda.is_available():
        raise RuntimeError("An NVIDIA CUDA GPU is required for this audio runtime.")
    if not torch.cuda.is_bf16_supported() and kind != "effects":
        raise RuntimeError(
            "Qwen requires an NVIDIA GPU with BF16 support for this runtime."
        )
    required = (
        ["model_config.json", "model.safetensors"]
        if kind == "effects"
        else [
            "config.json",
            "generation_config.json",
            "tokenizer_config.json",
            "vocab.json",
            "merges.txt",
            "model.safetensors",
            "speech_tokenizer/config.json",
            "speech_tokenizer/model.safetensors",
        ]
    )
    for name in required:
        path = root / "models" / name
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError(f"Model file missing: {name}")
        if path.suffix == ".safetensors":
            with safe_open(str(path), framework="pt", device="cpu") as weights:
                if not list(weights.keys()):
                    raise RuntimeError(f"Empty model: {name}")
    marker = json.loads((root / "model-revision.json").read_text())
    if marker != {"model": repo, "revision": revision}:
        raise RuntimeError("Model revision does not match this runtime.")
    if kind == "effects":
        from stable_audio_tools.models.factory import create_model_from_config

        for name in [
            "config.json",
            "model.safetensors",
            "spiece.model",
            "tokenizer.json",
        ]:
            if not (root / "t5" / name).is_file():
                raise RuntimeError("T5 text encoder is incomplete.")
    else:
        from qwen_tts import Qwen3TTSModel
    return {
        "ready": True,
        "modelReady": True,
        "cuda": torch.version.cuda,
        "gpu": torch.cuda.get_device_name(0),
    }


def generate(root, variant, request, output):
    kind = validate(request, variant)
    import numpy as np
    import soundfile as sf
    import torch

    torch.set_num_threads(4)
    if not torch.cuda.is_available():
        raise RuntimeError(
            "NVIDIA CUDA is unavailable. Check Settings → Audio → Generative."
        )
    seed = request.get("seed")
    if seed is None:
        seed = int.from_bytes(os.urandom(4), "little")
    torch.manual_seed(seed)
    output.mkdir(parents=True, exist_ok=True)
    files = []
    progress("Loading audio model")
    if kind == "effects":
        from stable_audio_tools.models.factory import create_model_from_config
        from stable_audio_tools.inference.generation import generate_diffusion_cond
        from safetensors.torch import load_file

        config = json.loads((root / "models/model_config.json").read_text())
        for condition in config["model"]["conditioning"]["configs"]:
            if condition["type"] == "t5":
                condition["config"]["model_path"] = str(root / "t5")
        model = create_model_from_config(config)
        model.load_state_dict(
            load_file(str(root / "models/model.safetensors"), device="cpu")
        )
        model = model.eval().requires_grad_(False).to("cuda", dtype=torch.float16)
        sr = config["sample_rate"]
        for index in range(request.get("variations", 1)):
            progress(f"Generating take {index + 1}")
            take_seed = (seed + index) % 2**32
            with torch.inference_mode():
                audio = (
                    generate_diffusion_cond(
                        model,
                        steps=8,
                        cfg_scale=1.0,
                        conditioning=[
                            {
                                "prompt": request["prompt"].strip(),
                                "seconds_total": request["duration"],
                            }
                        ],
                        sample_size=config["sample_size"],
                        batch_size=1,
                        seed=take_seed,
                        device="cuda",
                        sampler_type="pingpong",
                    )[0]
                    .float()
                    .cpu()
                    .numpy()
                    .T
                )
            audio = audio[: round(request["duration"] * sr)]
            peak = float(np.max(np.abs(audio)))
            if not np.isfinite(audio).all() or peak < 1e-8:
                raise RuntimeError(
                    "The model produced invalid or silent audio. Try another seed."
                )
            audio = audio / peak * 0.98
            name = f"take-{index + 1}.wav"
            sf.write(output / name, audio, sr, subtype="PCM_16")
            files.append({"file": name, "seed": take_seed})
    else:
        from qwen_tts import Qwen3TTSModel

        model = Qwen3TTSModel.from_pretrained(
            str(root / "models"),
            device_map="cuda:0",
            dtype=torch.bfloat16,
            attn_implementation="sdpa",
        )
        options = {
            "text": request["prompt"].strip(),
            "language": request.get("language", "English"),
            "max_new_tokens": 256,
            "non_streaming_mode": True,
            "do_sample": True,
        }
        for key, arg in [
            ("temperature", "temperature"),
            ("topP", "top_p"),
            ("repetitionPenalty", "repetition_penalty"),
        ]:
            if request.get(key) is not None:
                options[arg] = float(request[key])
        progress("Generating speech")
        clone_prompt = None
        if kind == "clone":
            audio, sample_rate = sf.read(
                request["referencePath"], dtype="float32", always_2d=True
            )
            if not 0.5 <= len(audio) / sample_rate <= 30:
                raise ValueError("Use a reference between 0.5 and 30 seconds long.")
            clone_prompt = model.create_voice_clone_prompt(
                ref_audio=(audio.mean(axis=1), sample_rate),
                ref_text=request["referenceText"],
            )
        pieces = []
        for chunk in speech_chunks(request["prompt"].strip()):
            options["text"] = chunk
            if kind == "preset":
                wavs, sr = model.generate_custom_voice(
                    speaker=request.get("speaker", "Ryan"),
                    instruct=request.get("instruction", ""),
                    **options,
                )
            elif kind == "design":
                wavs, sr = model.generate_voice_design(
                    instruct=request["instruction"], **options
                )
            else:
                wavs, sr = model.generate_voice_clone(
                    voice_clone_prompt=clone_prompt, **options
                )
            if len(wavs[0]) / sr >= 20.9:
                raise RuntimeError(
                    "A speech segment exceeded the model limit. Add punctuation or shorten the text."
                )
            if pieces:
                pieces.append(np.zeros(round(0.12 * sr), dtype=np.float32))
            pieces.append(np.asarray(wavs[0], dtype=np.float32))
        audio = np.concatenate(pieces)
        if (
            not np.isfinite(audio).all()
            or not len(audio)
            or np.max(np.abs(audio)) < 1e-8
        ):
            raise RuntimeError("The model produced invalid or silent speech.")
        sf.write(output / "take-1.wav", np.clip(audio, -1, 1), sr, subtype="PCM_16")
        files.append({"file": "take-1.wav", "seed": seed})
    print(json.dumps({"files": files, "sampleRate": sr}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["setup", "check", "generate"])
    parser.add_argument("variant", choices=MODELS)
    parser.add_argument("root", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--request", type=Path)
    args = parser.parse_args()
    try:
        if args.operation == "setup":
            setup(args.root, args.variant)
            print(json.dumps(check(args.root, args.variant)), flush=True)
        elif args.operation == "check":
            print(json.dumps(check(args.root, args.variant)), flush=True)
        else:
            import sys

            generate(
                args.root,
                args.variant,
                json.loads(args.request.read_text())
                if args.request
                else json.load(sys.stdin),
                args.output,
            )
    except Exception as error:
        import sys

        print(f"{type(error).__name__}: {error}", file=sys.stderr, flush=True)
        sys.exit(1)
