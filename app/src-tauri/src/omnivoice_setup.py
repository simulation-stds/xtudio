"""Install the pinned OmniVoice Q8 speech CLI in a managed audio runtime."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import urllib.request
import wave

RELEASE = "0.6.1"
REVISION = "361609388ae572a820d085185bbbe2a2aac4b30e"
GGUF = f"https://huggingface.co/Serveurperso/OmniVoice-GGUF/resolve/{REVISION}"
IMAGE = f"VoiceStudio-{RELEASE}-linux-x64.AppImage"
ASSETS = {
    IMAGE: (f"https://github.com/debpalash/VoiceStudio/releases/download/v{RELEASE}/{IMAGE}", "6d432fecd4b7c5d40fb4c5d7698d487d5aad45f7179a2a1d0239e7262b8098e5"),
    "omnivoice-base-Q8_0.gguf": (f"{GGUF}/omnivoice-base-Q8_0.gguf", "2882d887921798aea13d45236556bdf8012842ab6f8cd2690943eead6289f298"),
    "omnivoice-tokenizer-Q8_0.gguf": (f"{GGUF}/omnivoice-tokenizer-Q8_0.gguf", "75204fa566a8e30984e7a1066da6557184c9fd099c8f1bc0cb5b9415edfec255"),
}
BINARY = "omnivoice-tts-linux-x86_64"


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def asset(cache, name):
    url, expected = ASSETS[name]
    path = cache / name
    if path.is_file() and digest(path) == expected:
        return path
    print(f"Downloading {name}", flush=True)
    with tempfile.NamedTemporaryFile(dir=cache, delete=False) as handle:
        staged = Path(handle.name)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Xtudio/OmniVoice"})
            with urllib.request.urlopen(request, timeout=120) as response:
                shutil.copyfileobj(response, handle, length=1024 * 1024)
            handle.flush()
            if digest(staged) != expected:
                raise RuntimeError(f"OmniVoice checksum did not match for {name}. Retry setup.")
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)
    return path


def verify_wav(path):
    with wave.open(str(path)) as clip:
        if clip.getframerate() != 24000 or clip.getnframes() < 2400:
            raise RuntimeError("The OmniVoice verification did not produce usable speech.")


def install(root, cache):
    if os.uname().machine != "x86_64":
        raise RuntimeError("This OmniVoice Q8 runtime requires Linux x86-64 and Vulkan.")
    cache.mkdir(parents=True, exist_ok=True)
    image = asset(cache, IMAGE)
    extractor = shutil.which("unsquashfs")
    if not extractor:
        raise RuntimeError("Install squashfs-tools on Linux, then retry OmniVoice setup.")
    # The verified AppImage has a standard ELF64 header followed by its SquashFS payload.
    with image.open("rb") as file:
        header = file.read(64)
        section_start = struct.unpack_from("<Q", header, 40)[0]
        entry_size, entries = struct.unpack_from("<HH", header, 58)
        offset = section_start + entry_size * entries
        file.seek(offset)
        if file.read(4) != b"hsqs":
            raise RuntimeError("The verified OmniVoice archive has no SquashFS payload.")
    models = root / "models"
    models.mkdir(exist_ok=True)
    for name in sorted(ASSETS.keys() - {IMAGE}):
        (models / name).symlink_to(asset(cache, name).resolve())
    with tempfile.TemporaryDirectory(dir=root) as work:
        unpacked = Path(work) / "bundle"
        subprocess.run([extractor, "-processors", "3", "-o", str(offset), "-d", str(unpacked),
                        str(image), "resources/bin/*"], stdout=subprocess.DEVNULL, check=True, timeout=120)
        files = unpacked / "resources/bin"
        native = root / "bin"
        native.mkdir()
        for source in files.iterdir():
            if source.name == BINARY or source.name.startswith("libggml"):
                shutil.copy2(source, native / source.name)
        output = Path(work) / "probe.wav"
        subprocess.run([str(native / BINARY), "--model", str(models / "omnivoice-base-Q8_0.gguf"),
                        "--codec", str(models / "omnivoice-tokenizer-Q8_0.gguf"), "-o", str(output),
                        "--lang", "Spanish", "--steps", "32", "--seed", "42"],
                       input="Hola. Esta es una prueba.", text=True, cwd=native,
                       env={**os.environ, "GGML_BACKEND": "Vulkan0", "LD_LIBRARY_PATH": str(native)},
                       check=True, timeout=120)
        verify_wav(output)
    (root / "model-revision.json").write_text(json.dumps({"runtime": RELEASE, "revision": REVISION}))
    print(json.dumps({"ready": True, "modelReady": True}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    install(args.root, args.cache)
