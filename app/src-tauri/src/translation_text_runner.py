"""Install and run the pinned Qwen 4B translation model locally with CUDA or CPU."""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
import platform
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tarfile
import tempfile
import time
import urllib.error
import urllib.request

RELEASE = "b13171"
REVISION = "4edb920b6f14e3b9284d4502a6485103d72cde05"
MODEL = "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
LLAMA = f"llama-{RELEASE}-bin-ubuntu-cuda-12.8-x64.tar.gz"
CUDA = f"cudart-llama-{RELEASE}-bin-ubuntu-cuda-12.8-x64.tar.gz"
REPO = "lmstudio-community/Qwen3-4B-Instruct-2507-GGUF"
GITHUB = f"https://github.com/ggml-org/llama.cpp/releases/download/{RELEASE}"
ASSETS = {
    LLAMA: (f"{GITHUB}/{LLAMA}", "cf3216ad10c759152cefae78fd99ed06c3463a0fbe0ca90d03acf237cf666742"),
    CUDA: (f"{GITHUB}/{CUDA}", "ae71fc04fd352174d58f64280ffec8fef0b082e78abab54cf32b711581878699"),
    MODEL: (f"https://huggingface.co/{REPO}/resolve/{REVISION}/{MODEL}", "8cdb57cbb880d313736a9bc4e3d3d2485f145b5e19cf33783746e753e82641fc"),
}


def checksum(path):
    if not path.is_file():
        return None
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def asset(cache, name):
    url, digest = ASSETS[name]
    dest = cache / name
    with (cache / (name + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if checksum(dest) == digest:
            return dest
        print(f"Downloading {name}", flush=True)
        with tempfile.NamedTemporaryFile(dir=cache, prefix=".download-", delete=False) as handle:
            staged = Path(handle.name)
            try:
                with urllib.request.urlopen(url, timeout=100) as response:
                    shutil.copyfileobj(response, handle, 1024 * 1024)
                handle.flush()
                if checksum(staged) != digest:
                    raise RuntimeError(f"Checksum mismatch for {name}. Try Repair.")
                staged.replace(dest)
            finally:
                staged.unlink(missing_ok=True)
    return dest


def install(root, cache):
    if platform.machine() != "x86_64":
        raise RuntimeError("The managed Qwen runtime requires x86-64 Linux.")
    cache.mkdir(parents=True, exist_ok=True)
    runtime = root / "runtime"
    for filename in (LLAMA, CUDA):
        archive = asset(cache, filename)
        print(f"Unpacking {filename}", flush=True)
        with tarfile.open(archive, "r:gz") as opened:
            opened.extractall(runtime, filter="data")
    models = root / "models"
    models.mkdir(exist_ok=True)
    weights = models / "model.gguf"
    source = asset(cache, MODEL)
    if not weights.exists():
        try:
            os.link(source, weights)
        except OSError:
            with tempfile.NamedTemporaryFile(dir=models, delete=False) as handle:
                staged = Path(handle.name)
                try:
                    with source.open("rb") as payload:
                        shutil.copyfileobj(payload, handle, 1024 * 1024)
                    handle.flush()
                    staged.replace(weights)
                finally:
                    staged.unlink(missing_ok=True)
    elif checksum(weights) != ASSETS[MODEL][1]:
        raise RuntimeError("The installed Qwen weights are incomplete. Try Repair.")
    with server(root) as backend:
        translate(backend, "Translate into Spanish, output only the translation. Hello.")
    (root / "model-revision.json").write_text(json.dumps({"repository": REPO, "revision": REVISION, "runtime": RELEASE}))
    print(json.dumps({"ready": True, "modelReady": True}), flush=True)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


@contextlib.contextmanager
def server(root):
    binary = root / "runtime" / f"llama-{RELEASE}" / "llama-server"
    libraries = root / "runtime" / CUDA.removesuffix(".tar.gz")
    env = dict(os.environ, LD_LIBRARY_PATH=os.pathsep.join(map(str, (binary.parent, libraries))))
    options = [
        ("CUDA", ["--device", "CUDA0", "-ngl", "99"]),
        ("CPU", ["--device", "none", "-ngl", "0", "-t", str(min(8, os.cpu_count() or 4))]),
    ]
    with contextlib.ExitStack() as stack:
        for device, flags in options:
            try:
                backend = stack.enter_context(start_server(root, binary, env, flags))
            except RuntimeError as error:
                if device == "CPU":
                    raise RuntimeError("Qwen could not start on GPU or CPU. Repair the local runtime.") from error
                print("Qwen CUDA unavailable. Trying CPU.", flush=True)
            else:
                print(f"Qwen local translation on {device}.", flush=True)
                break
        yield backend


@contextlib.contextmanager
def start_server(root, binary, env, device_flags):
    with socket.socket() as address:
        address.bind(("127.0.0.1", 0))
        port = address.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="qwen-translation-") as directory:
        key = secrets.token_urlsafe(32)
        key_path = Path(directory) / "key"
        key_path.write_text(key + "\n")
        key_path.chmod(0o600)
        proc = subprocess.Popen(
            [str(binary), "-m", str(root / "models" / "model.gguf"),
             "--host", "127.0.0.1", "--port", str(port), "--alias", "qwen-translation",
             "--api-key-file", str(key_path), "--no-webui", *device_flags, "-c", "4096", "-np", "1"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env,
        )
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
            base = f"http://127.0.0.1:{port}"
            headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
            health = urllib.request.Request(base + "/health", headers=headers)
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    raise RuntimeError("Qwen could not start. Check the NVIDIA driver and repair the runtime.")
                try:
                    with opener.open(health, timeout=2) as response:
                        if json.load(response).get("status") == "ok":
                            break
                except (OSError, ValueError):
                    pass
                time.sleep(0.2)
            else:
                raise RuntimeError("Qwen did not become ready. Check GPU memory and try again.")
            yield opener, base, headers
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def translate(backend, prompt, pronunciation=False):
    opener, base, headers = backend
    instruction, _, source = prompt.partition("\n")
    payload = {
        "model": "qwen-translation",
        "messages": [{"role": "system", "content": instruction}, {"role": "user", "content": source}],
        "temperature": 0, "seed": 52, "max_tokens": 512,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    if pronunciation:
        fields = {key: {"type": "string"} for key in ("cueId", "word", "sourceWord")}
        fields["readings"] = {"type": "array", "items": {"type": "string"}, "maxItems": 3}
        payload["response_format"] = {"type": "json_schema", "json_schema": {
            "name": "pronunciations", "strict": True,
            "schema": {"type": "array", "maxItems": 3, "items": {
                "type": "object", "properties": fields, "required": list(fields), "additionalProperties": False,
            }},
        }}
    request = urllib.request.Request(
        base + "/v1/chat/completions", data=json.dumps(payload).encode(), headers=headers,
    )
    try:
        with opener.open(request, timeout=75) as response:
            result = json.load(response)["choices"][0]
    except (OSError, ValueError, KeyError, IndexError):
        raise RuntimeError("Local Qwen did not return a translation. Check its setup and retry.") from None
    text = (result.get("message", {}).get("content") or "").strip()
    if not text or result.get("finish_reason") != "stop":
        raise RuntimeError("Local Qwen returned an incomplete translation.")
    return text


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["setup", "translate"])
    parser.add_argument("root", type=Path)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--request", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--phase", default="Translating line")
    args = parser.parse_args()
    if args.operation == "setup":
        install(args.root, args.cache)
        return
    prompts = json.loads(args.request.read_text(encoding="utf-8"))
    results = []
    with server(args.root) as backend:
        for index, prompt in enumerate(prompts):
            results.append(translate(backend, prompt, pronunciation=args.phase == "Checking names"))
            print(f"{args.phase} {index + 1}/{len(prompts)}", flush=True)
    args.output.write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
