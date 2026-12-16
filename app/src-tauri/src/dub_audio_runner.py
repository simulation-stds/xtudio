"""Render independently cached speech cues at their source timeline positions."""
import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path

RATE = 24000
MAX_RATE = 1.18
PCM_SILENCE = 0.003


def cache_key(cue, voice, voice_digest, language):
    payload = json.dumps([
        cue["id"], cue.get("speech") or cue["translation"], cue["take"], voice_digest, voice.get("preset"),
        voice.get("referenceText"), language,
    ], ensure_ascii=False).encode("utf-8")
    return "cue-" + hashlib.sha256(payload).hexdigest() + ".wav"


def change_tempo(samples, speed, ffmpeg, precision=9):
    if speed <= 1:
        return samples.copy()
    import numpy as np

    fitted = subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-f", "f32le", "-ar", str(RATE),
         "-ac", "1", "-i", "pipe:0", "-af", f"atempo={speed:.{precision}f}", "-f", "f32le", "pipe:1"],
        input=samples.astype("<f4").tobytes(), capture_output=True, check=True,
    ).stdout
    return np.frombuffer(fitted, dtype="<f4").copy()


def fade_edges(samples):
    import numpy as np

    fade = min(120, len(samples) // 2)
    if fade:
        ramp = np.linspace(0, 1, fade)
        samples[:fade] *= ramp
        samples[-fade:] *= ramp[::-1]


def fit(samples, slot, ffmpeg):
    speed = min(MAX_RATE, max(1.0, len(samples) / RATE / max(slot, 0.05)))
    samples = change_tempo(samples, speed, ffmpeg, precision=6)
    fade_edges(samples)
    return samples, speed


def plan_natural_clips(cues, clips, source_duration, ffmpeg):
    """Keep speaker gaps while fitting whole takes with limited tempo changes."""
    import math
    import numpy as np
    from scipy.optimize import linprog
    from scipy.sparse import lil_matrix

    max_speed = 1.06
    count = len(cues)
    starts = [cue["start"] for cue in cues]
    gaps = [max(0, after["start"] - before["end"]) for before, after in zip(cues, cues[1:])]
    changes = [before["speaker"] != after["speaker"] for before, after in zip(cues, cues[1:])]
    minimum_gaps = [gap if changed else min(gap, 0.120) for gap, changed in zip(gaps, changes)]
    earliest_starts = [starts[0], *(max(0, start - 0.6) for start in starts[1:])]

    def earliest_end(lengths):
        end = starts[0]
        for index, length in enumerate(lengths):
            if index:
                end = max(end + minimum_gaps[index-1], earliest_starts[index])
            end += length
        return end

    def schedule(lengths, end, allow_speedup):
        # The four groups are starts, seconds compressed, absolute start
        # deviations, and extra silence at speaker handoffs.
        costs = [0] * count + [9] * count + [1] * count + [4] * count
        rows = []

        for index, (length, original) in enumerate(zip(lengths, starts)):
            compression = count + index
            deviation = 2 * count + index
            rows.extend([
                ({index: 1, deviation: -1}, original),
                ({index: -1, deviation: -1}, -original),
            ])
            if index == count - 1:
                rows.append(({index: 1, compression: -1}, end - length))
                continue
            rows.append(({index: 1, index+1: -1, compression: -1}, -length - minimum_gaps[index]))
            if changes[index]:
                costs[deviation+1] = 2
                extra_gap = 3 * count + index
                rows.append(({index: -1, index+1: 1, compression: 1, extra_gap: -1}, length + gaps[index]))

        constraints = lil_matrix((len(rows), 4 * count))
        for index, (coefficients, _) in enumerate(rows):
            for column, value in coefficients.items():
                constraints[index, column] = value
        bounds = [(starts[0], starts[0]), *((start, None) for start in earliest_starts[1:])]
        bounds.extend((0, length * (1 - 1/max_speed) if allow_speedup and length >= 1.0 else 0)
                      for length in lengths)
        bounds.extend([(0, None)] * (2 * count))
        solution = linprog(costs, A_ub=constraints.tocsr(), b_ub=[limit for _, limit in rows],
                           bounds=bounds, method="highs")
        return solution.x if solution.success else None

    lengths = [len(samples) / RATE for samples in clips]
    source_tail = max(0, source_duration - cues[-1]["end"])
    target_end = source_duration - source_tail
    plan = schedule(lengths, target_end, True)
    if plan is None:
        # Give longer translations room to finish with their speaker pauses.
        modest_lengths = [length / 1.04 if length >= 1.0 else length for length in lengths]
        target_end = max(source_duration, earliest_end(modest_lengths) + .35)
        plan = schedule(lengths, target_end, True)
    if plan is None:
        raise RuntimeError("Could not place all translated lines while preserving the speaker pauses.")

    speeds = [min(max_speed, length / (length - gain)) if gain > .002 else 1.0
              for length, gain in zip(lengths, plan[count:2*count])]
    fitted = [change_tempo(samples, speed, ffmpeg) for samples, speed in zip(clips, speeds)]
    if any(not len(samples) for samples in fitted):
        raise RuntimeError("A translated line returned no audio after timing adjustment.")
    actual_lengths = [len(samples) / RATE for samples in fitted]
    # FFmpeg's output can differ slightly from its nominal length. Place the
    # actual frames so no samples need clipping and speaker pauses stay intact.
    plan = schedule(actual_lengths, max(target_end, earliest_end(actual_lengths) + 1/RATE), False)
    if plan is None:
        raise RuntimeError("Could not place the timed translation.")

    placements = []
    cursor = 0
    for index, (samples, speed) in enumerate(zip(fitted, speeds)):
        gap = math.ceil(minimum_gaps[index-1]*RATE - 1e-6) if index else 0
        start = max(cursor + gap, round(plan[index]*RATE))
        fade_edges(samples)
        placements.append((start, samples, speed))
        cursor = start + len(samples)
    return placements, cursor + round(source_tail*RATE)


def read_cue(path):
    import numpy as np
    import soundfile as sf

    try:
        if path.is_symlink() or not path.is_file():
            return None
        info = sf.info(path)
        if info.samplerate != RATE or info.channels != 1 or not 0 < info.frames <= RATE * 60:
            return None
        samples, _ = sf.read(path, dtype="float32")
        return samples if np.isfinite(samples).all() else None
    except (OSError, RuntimeError):
        return None


def load_voice_model(loader, model_path, torch):
    if torch.cuda.is_available():
        try:
            torch.cuda.init()
            model = loader(model_path, device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
            print("Dub: Qwen3-TTS on CUDA", flush=True)
            return model
        except RuntimeError as error:
            if "cuda" not in str(error).lower():
                raise
            print(f"Dub: CUDA initialization failed ({error})", flush=True)
    print("Dub: CUDA unavailable, running Qwen3-TTS on CPU", flush=True)
    return loader(model_path, device_map="cpu", dtype=torch.float32, attn_implementation="sdpa")


def render(request, destination, ffmpeg):
    if request.get("hybrid"):
        from dub_hybrid_render import render as render_hybrid
        return render_hybrid(request, destination, ffmpeg, read_cue, cache_key, load_voice_model, fade_edges)

    import gc
    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(4)
    language = request["language"]
    reference_text = request["referenceText"]
    cues = request["cues"]
    voices = request["voices"]
    previous = Path(request["previous"]) if request.get("previous") else None
    previews = request.get("previews", False)
    rendered = [None] * len(cues)
    model_paths = request["models"]
    omni_root = Path(request["omni"]) if request.get("omni") else None
    references = {}

    def trim(samples):
        active = np.flatnonzero(np.abs(samples) > PCM_SILENCE)
        if not len(active):
            raise RuntimeError("A voice line returned silence. Try regenerating the line.")
        return samples[max(0, active[0] - 480):active[-1] + 481]

    backend = "Vulkan0"

    def native_take(text, ref, ref_text, output, seed):
        nonlocal backend
        binary = omni_root / "bin/omnivoice-tts-linux-x86_64"
        args = [str(binary), "--model", str(omni_root / "models/omnivoice-base-Q8_0.gguf"),
                "--codec", str(omni_root / "models/omnivoice-tokenizer-Q8_0.gguf"),
                "-o", str(output), "--lang", language, "--steps", "32", "--seed", str(seed),
                "--ref-wav", str(ref), "--ref-text", str(ref_text)]
        try:
            while True:
                result = subprocess.run(args, cwd=binary.parent, input=text, text=True, capture_output=True,
                                        env={**os.environ, "GGML_BACKEND": backend, "LD_LIBRARY_PATH": str(binary.parent)},
                                        timeout=900 if backend == "CPU" else 100)
                if result.returncode == 0:
                    break
                diagnostic = result.stderr + result.stdout
                if backend == "Vulkan0" and any(reason in diagnostic for reason in
                        ("GGML_BACKEND=Vulkan0 not found", "backend_init failed", "VK_ERROR_DEVICE_LOST")):
                    backend = "CPU"
                    print("Dub: Vulkan unavailable, running OmniVoice on CPU", flush=True)
                    continue
                result.check_returncode()
        except (OSError, subprocess.SubprocessError) as error:
            raise RuntimeError(f"OmniVoice could not synthesize the cue on {backend}.") from error
        samples = read_cue(output)
        if samples is None:
            raise RuntimeError("OmniVoice returned invalid audio. Try regenerating the line.")
        return trim(samples)

    for variant, model_path in model_paths.items():
        pending = []
        voice_hashes = {}
        for name, voice in voices.items():
            if voice["model"] != variant:
                continue
            reference = voice.get("referencePath")
            digest = hashlib.sha256()
            digest.update(model_path.encode())
            digest.update((voice.get("preset") or "").encode())
            if omni_root is not None:
                digest.update(str(omni_root).encode())
                digest.update(reference_text.encode())
                digest.update(b"natural-takes-v1")
            if reference:
                with Path(reference).open("rb") as handle:
                    digest.update(hashlib.file_digest(handle, "sha256").digest())
            voice_hashes[name] = digest.hexdigest()
        for index, cue in enumerate(cues):
            voice = voices[cue["speaker"]]
            if voice["model"] != variant:
                continue
            filename = cache_key(cue, voice, voice_hashes[cue["speaker"]], language)
            output_path = destination / filename
            cached = read_cue(previous / filename) if previous is not None else None
            if cached is not None:
                sf.write(output_path, cached, RATE, subtype="FLOAT")
                rendered[index] = (output_path, True)
            else:
                pending.append((index, cue, voice, output_path))
        if not pending:
            continue
        needs_voice = omni_root is None or any(not voice.get("referencePath") for _, _, voice, _ in pending)
        model = load_voice_model(Qwen3TTSModel.from_pretrained, model_path, torch) if needs_voice else None
        if omni_root is not None:
            for _, cue, voice, _ in pending:
                speaker = cue["speaker"]
                if speaker not in references:
                    ref = destination / (voice_hashes[speaker][:16] + "-reference.wav")
                    ref_text = ref.with_suffix(".txt")
                    if voice.get("referencePath"):
                        ref = Path(voice["referencePath"])
                        ref_text.write_text(voice["referenceText"], encoding="utf-8")
                    else:
                        torch.manual_seed(42)
                        ref_wavs, ref_rate = model.generate_custom_voice(
                            text=reference_text, language=language, speaker=voice["preset"],
                            max_new_tokens=512, do_sample=False, non_streaming_mode=True,
                        )
                        if ref_rate != RATE:
                            raise RuntimeError("The preset reference returned an unexpected sample rate.")
                        sf.write(ref, np.asarray(ref_wavs[0]).reshape(-1), RATE)
                        ref_text.write_text(reference_text, encoding="utf-8")
                    references[speaker] = (ref, ref_text)
            del model
            gc.collect()
            torch.cuda.empty_cache()
        prompts = {}
        for index, cue, voice, out in pending:
            speaker = cue["speaker"]
            seed_bytes = f"{cue['id']}:{cue['take']}".encode()
            torch.manual_seed(int.from_bytes(hashlib.sha256(seed_bytes).digest()[:4], "little"))
            options = dict(text=cue.get("speech") or cue["translation"], language=language, max_new_tokens=768,
                           do_sample=True, non_streaming_mode=True)
            if omni_root is not None:
                ref, ref_text = references[speaker]
                native = out.with_suffix(".native.wav")
                seed = int.from_bytes(hashlib.sha256(seed_bytes).digest()[:4], "little") & 0x7fffffff
                speech = options["text"]
                punctuated = speech.rstrip(".") + "."
                attempts = dict.fromkeys([(speech, seed), (punctuated, seed),
                                          (speech, (seed+1) & 0x7fffffff),
                                          (punctuated, (seed+2) & 0x7fffffff)])
                minimum = max(.22, len(speech.split()) / 10)
                last_error = None
                for text, take_seed in attempts:
                    try:
                        samples = native_take(text, ref, ref_text, native, take_seed)
                        if len(samples) / RATE >= minimum:
                            break
                    except RuntimeError as error:
                        last_error = error
                    finally:
                        native.unlink(missing_ok=True)
                else:
                    raise RuntimeError(f"OmniVoice could not generate a complete take for {cue['id']}.") from last_error
                wavs, sr = [samples], RATE
            elif voice.get("referencePath"):
                if speaker not in prompts:
                    prompts[speaker] = model.create_voice_clone_prompt(
                        ref_audio=voice["referencePath"], ref_text=voice["referenceText"],
                        x_vector_only_mode=False,
                    )
                wavs, sr = model.generate_voice_clone(**options, voice_clone_prompt=prompts[speaker])
            else:
                wavs, sr = model.generate_custom_voice(**options, speaker=voice["preset"])
            samples = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
            if sr != RATE or not 0 < len(samples) <= RATE * 60 or not np.isfinite(samples).all():
                raise RuntimeError("A voice line returned invalid audio. Try regenerating the line.")
            samples = trim(samples)
            if previews:
                sf.write(destination / f"preview-{index}.wav", samples, RATE, subtype="PCM_16")
            else:
                sf.write(out, samples, RATE, subtype="FLOAT")
            rendered[index] = (out, False)
            print(f"Dub: {sum(item is not None for item in rendered)}/{len(cues)} lines", flush=True)
        del prompts
        if omni_root is None:
            del model
        gc.collect()
        torch.cuda.empty_cache()
    if any(item is None for item in rendered):
        raise RuntimeError("Some voice lines could not be generated.")
    if previews:
        return {"clips": len(rendered)}
    mixed = np.zeros(round(request["duration"] * RATE), dtype=np.float32)
    records = []
    natural_placements = None
    if omni_root is not None:
        clips = [read_cue(path) for path, _ in rendered]
        if any(samples is None for samples in clips):
            raise RuntimeError("A staged cue could not be read.")
        natural_placements, needed_frames = plan_natural_clips(cues, clips, request["duration"], ffmpeg)
        if needed_frames > len(mixed):
            mixed = np.pad(mixed, (0, needed_frames - len(mixed)))

    previous_stop = 0
    for index, (cue, (path, reused)) in enumerate(zip(cues, rendered)):
        next_start = cues[index+1]["start"] if index+1 < len(cues) else request["duration"]
        source_overlap = max(0, cues[index-1]["end"] - cue["start"]) if index else 0
        if natural_placements is not None:
            start, samples, speed = natural_placements[index]
            natural_duration = len(clips[index]) / RATE
        else:
            samples = read_cue(path)
            if samples is None:
                raise RuntimeError("A staged cue could not be read.")
            natural_duration = len(samples) / RATE
            start = max(round(cue["start"] * RATE), previous_stop - round(source_overlap * RATE))
            samples, speed = fit(samples, max(next_start, cue["end"]) - start / RATE, ffmpeg)
        stop = start + len(samples)
        if stop > len(mixed):
            mixed = np.pad(mixed, (0, stop - len(mixed)))
        mixed[start:stop] += samples
        previous_stop = max(previous_stop, stop)
        records.append({
            "id": cue["id"], "duration": natural_duration, "start": start / RATE,
            "end": stop / RATE, "speed": speed, "overrun": max(0, stop / RATE - next_start),
            "sourceOverlap": source_overlap, "reused": reused,
        })
    peak = float(np.max(np.abs(mixed)))
    if peak > 0.98:
        mixed *= 0.98 / peak
    sf.write(destination / "dub.wav", mixed, RATE, subtype="PCM_16")
    return {"duration": len(mixed) / RATE, "cues": records}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--request", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--ffmpeg", required=True)
    args = parser.parse_args()
    request = json.loads(args.request.read_text(encoding="utf-8"))
    destination = args.destination.resolve(strict=True)
    report = render(request, destination, args.ffmpeg)
    (destination / "timing.json").write_text(json.dumps(report), encoding="utf-8")


if __name__ == "__main__":
    main()
