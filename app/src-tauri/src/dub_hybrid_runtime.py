"""Install and run the pinned audio.cpp hybrid dubbing runtime."""
import argparse
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
import tempfile
import time
import urllib.request
import wave

RELEASE = "v0.9.8-mr3-acemusic"
ARCHIVE = f"audio-{RELEASE}-bin-ubuntu-x64-vulkan.tar.gz"
MOSS = "moss_tts_v15"
COSY = "cosyvoice3"
MODELS = {
    MOSS: "moss_tts_v15_q4_k_codec_f16.gguf",
    COSY: "cosyvoice3-q8_0.gguf",
}
ASSETS = {
    ARCHIVE: (f"https://github.com/0xShug0/audio.cpp/releases/download/{RELEASE}/{ARCHIVE}",
              114808108, "f2242eedefabd88e0738f64cf3fa220a980695bd6f6abe9e96f6005390557438"),
    MODELS[MOSS]: ("https://huggingface.co/christopherthompson81/MOSS-TTS-v1.5-GGUF/resolve/a8acc93aef7acc2e74eafe3a70833b33a92fd38a/"
                   + MODELS[MOSS], 9258125760, "c33951b9cf49c21c8af8a73176c20f688687ca1a5b8c0a84b6edd19a5feef7cd"),
    MODELS[COSY]: ("https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/CosyVoice3-GGUF/"
                   + MODELS[COSY], 2257658336, "d13bd731ead92d6d514d5749d9b59ea1b3ae735569fa46978250caaf5c983133"),
}


def verified(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == digest


def asset(cache, name):
    url, size, digest = ASSETS[name]
    target = cache / name
    partial = target.with_suffix(target.suffix + ".partial")
    with target.with_suffix(target.suffix + ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if verified(target, size, digest):
            print(f"Verified cached {name}", flush=True)
            return target
        if partial.is_file() and (partial.stat().st_size > size or
                                  (partial.stat().st_size == size and not verified(partial, size, digest))):
            partial.unlink()
        for attempt in range(4):
            offset = partial.stat().st_size if partial.exists() else 0
            if offset == size:
                break
            print(f"Downloading {name} ({offset // 1_000_000}/{size // 1_000_000} MB)", flush=True)
            headers = {"User-Agent": "Xtudio/Hybrid-Dub"}
            if offset:
                headers["Range"] = f"bytes={offset}-"
            try:
                request = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(request, timeout=100) as response:
                    if response.status == 206:
                        if not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                            raise OSError("the server returned an unexpected download range")
                    elif response.status == 200:
                        offset = 0
                    else:
                        raise OSError(f"unexpected HTTP status {response.status}")
                    with partial.open("ab" if offset else "wb") as stream:
                        while block := response.read(4 * 1024 * 1024):
                            offset += len(block)
                            if offset > size:
                                raise OSError("download exceeds the pinned asset size")
                            stream.write(block)
                    if offset != size:
                        raise OSError("the download ended early")
            except (OSError, EOFError, http.client.HTTPException) as error:
                if attempt == 3:
                    raise RuntimeError(f"Could not finish downloading {name}. Retry setup.") from error
                time.sleep(2**attempt)
        if not verified(partial, size, digest):
            partial.unlink(missing_ok=True)
            raise RuntimeError(f"Checksum mismatch for {name}. Retry setup.")
        partial.replace(target)
        return target


def invoke(root, args, timeout):
    binary = root / "native/audiocpp_cli"
    return subprocess.run([str(binary), *map(str, args)], cwd=binary.parent, text=True,
                          capture_output=True, timeout=timeout)


def device_options(root, family, priority):
    result = invoke(root, ["--list-devices", "--json"], 20)
    if result.returncode:
        return [{"backend": "cpu", "index": 0, "description": "CPU"}]
    devices = json.loads(result.stdout)["devices"]
    enough = ASSETS[MODELS[family]][1] + (850_000_000 if family == MOSS else 400_000_000)
    supported = [d for d in devices if d["backend"] == "cpu" or
                 (d["backend"] == "vulkan" and d["type"] in ("gpu", "igpu") and d["memory"]["free_bytes"] >= enough)]
    def rank(device):
        keys = (device["name"].casefold(), device["description"].casefold(),
                (device.get("pci_bus_id") or "-").casefold())
        chosen = next((i for i, key in enumerate(priority) if key.casefold() in keys), len(priority))
        return chosen, {"gpu": 0, "igpu": 1, "cpu": 2}.get(device["type"], 3)
    return sorted(supported, key=rank) or [{"backend": "cpu", "index": 0, "description": "CPU"}]


def model_arguments(root, family, device):
    return ["--family", family, "--model", root / "models" / MODELS[family],
            "--backend", device["backend"], "--device", device["index"],
            "--threads", min(8, os.cpu_count() or 4)]


def valid_wav(path):
    try:
        with wave.open(str(path)) as clip:
            return (clip.getnchannels() == 1 and clip.getframerate() == 24000 and
                    clip.getsampwidth() == 2 and 1200 <= clip.getnframes() <= 60 * 24000 and
                    len(clip.readframes(clip.getnframes())) == 2 * clip.getnframes())
    except (OSError, EOFError, wave.Error):
        return False


def synthesize(root, family, requests, out, priorities, task="clon"):
    """Run one batch per device, retaining valid outputs if that device fails partway."""
    out.mkdir(parents=True, exist_ok=True)
    total = len(requests)
    with tempfile.TemporaryDirectory(dir=out, prefix="requests-") as scratch:
        request_file = Path(scratch) / "sequence.json"
        diagnostic = ""
        for device in device_options(root, family, priorities):
            if not requests:
                return
            request_file.write_text(json.dumps({"requests": requests}, ensure_ascii=False))
            description = device["description"]
            print(f"Dub: {family} on {description} ({len(requests)} lines)", flush=True)
            resolved = {}
            try:
                timeout = max(120, len(requests) * (180 if device["backend"] == "cpu" else 55))
                result = invoke(root, ["--task", task, *model_arguments(root, family, device),
                                       "--request-sequence", request_file, "--out-dir", out], timeout)
                diagnostic = (result.stderr or result.stdout)[-1800:]
            except (OSError, subprocess.SubprocessError) as error:
                diagnostic = str(error)
            for request in requests:
                output = out / (request["id"] + ".wav")
                if valid_wav(output):
                    resolved[request["id"]] = output
                else:
                    output.unlink(missing_ok=True)
            requests = [r for r in requests if r["id"] not in resolved]
            print(f"Dub: {family} {total - len(requests)}/{total} lines ready", flush=True)
            if not requests:
                return
        raise RuntimeError(f"{family} could not generate {len(requests)} lines. {diagnostic}")


def install(root, cache, priority):
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise RuntimeError("The MOSS / CosyVoice runtime requires x86-64 Linux.")
    cache.mkdir(parents=True, exist_ok=True)
    archive = asset(cache, ARCHIVE)
    native = root / "native"
    native.mkdir()
    with tarfile.open(archive, "r:gz") as bundle:
        bundle.extractall(native, members=[m for m in bundle
            if m.name.removeprefix("./") in {"audiocpp_cli", "LICENSE"} or
               m.name.removeprefix("./").startswith("model_specs/")], filter="data")
    models = root / "models"
    models.mkdir()
    for name in MODELS.values():
        (models / name).symlink_to(asset(cache, name).resolve())
    with tempfile.TemporaryDirectory(dir=root, prefix="probe-") as scratch:
        probe = Path(scratch)
        phrase = "Hola, vamos a probar esta voz."
        synthesize(root, MOSS, [{"id": "moss", "text": phrase,
            "options": {"language": "Spanish", "duration_frames": 35, "seed": 42}}], probe, priority, "tts")
        synthesize(root, COSY, [{"id": "cosy", "text": "El audio está listo.", "voice_ref": str(probe / "moss.wav"),
            "reference_text": phrase, "options": {"template_name": "zero_shot", "seed": 42}}], probe, priority)
    (root / "model-revision.json").write_text(json.dumps({"runtime": RELEASE, "checksums": {k:v[2] for k,v in ASSETS.items()}}))
    print(json.dumps({"ready": True, "modelReady": True}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--device-order", default="[]")
    args = parser.parse_args()
    install(args.root, args.cache, json.loads(args.device_order))
