"""Exclusive maintenance of the managed Linux model store.

Only lifecycle-owned installations and known temporary/cache paths are removed.
Legacy generations keep their active publications until explicitly migrated.
"""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import time

GRACE_SECONDS = 7 * 24 * 60 * 60
INSTALL_NAME = re.compile(r"install-[A-Za-z0-9-]+\Z")
HASH_NAME = re.compile(r"[0-9a-f]{64}\Z")
HF_CACHE = "assets/audio-generation/hf/hub/"
TOOL_CACHES = {
    "audio-qwen_06": [HF_CACHE + "models--Qwen--Qwen3-TTS-12Hz-0.6B-CustomVoice"],
    "audio-qwen_17": [HF_CACHE + "models--Qwen--Qwen3-TTS-12Hz-1.7B-CustomVoice"],
    "audio-qwen_clone_06": [HF_CACHE + "models--Qwen--Qwen3-TTS-12Hz-0.6B-Base"],
    "audio-qwen_clone_17": [HF_CACHE + "models--Qwen--Qwen3-TTS-12Hz-1.7B-Base"],
    "audio-qwen_design": [HF_CACHE + "models--Qwen--Qwen3-TTS-12Hz-1.7B-VoiceDesign"],
    "audio-stable_audio": [HF_CACHE + "models--stabilityai--stable-audio-open-small", HF_CACHE + "models--google-t5--t5-base"],
    "audio-sensevoice": [HF_CACHE + "models--FunAudioLLM--SenseVoiceSmall"],
    "audio-phoneme_aligner": [HF_CACHE + "models--facebook--wav2vec2-lv-60-espeak-cv-ft"],
    "audio-translation_qwen_4b": ["assets/audio-translation"],
    "audio-dub_hybrid": ["assets/dub-hybrid"],
    "audio-omnivoice_q8": ["assets/omnivoice-q8"],
    "flux2": ["assets/flux2"],
    "musetalk": ["assets/musetalk"],
    "whisperx": ["assets/whisperx-public"],
}


def contained(root, path):
    return path != root and path.resolve(strict=False).is_relative_to(root)


def read(path):
    try:
        return path.read_text().strip()
    except FileNotFoundError:
        return None


def locations(root):
    for loc in sorted(root.glob("tools/*/*/*")):
        if loc.is_dir() and not loc.is_symlink() and loc.resolve() == loc:
            yield loc, False
    for loc in sorted(root.glob("profiles/*/staging/linux-*/*/*")):
        if loc.is_dir() and not loc.is_symlink() and loc.resolve() == loc:
            yield loc, True


def pointer(location, key):
    name = read(location / key)
    if name is None:
        return None
    if not INSTALL_NAME.fullmatch(name):
        raise ValueError(f"Invalid {key} pointer at {location}")
    p = location / "generations" / name
    if not p.is_dir() or p.is_symlink():
        raise ValueError(f"Missing {key} generation at {location}")
    return p


def attached(root, location, staging):
    if staging:
        return read(location / "attached") == "staging" and not (location / "detached").exists()
    relative = location.relative_to(root / "tools")
    for profile in root.glob("profiles/*/*"):
        ref = profile / relative
        if read(ref / "attached") == "primary" and not (ref / "detached").exists():
            return True
    return False


def stale(path, now, grace):
    return path.exists() and now - path.stat().st_mtime >= grace


def related(path, candidate):
    return path == candidate or path.is_relative_to(candidate)


def references(root, candidates, anchor):
    """Protect symlink consumers and workers that may outlive their desktop."""
    blocked = set()
    if not candidates:
        return blocked

    def check(p):
        for candidate in candidates:
            if related(p, candidate):
                blocked.add(candidate)

    candidates = set(candidates)
    stack = [root]
    while stack:
        directory = stack.pop()
        if directory in candidates:
            continue
        for entry in os.scandir(directory):
            p = Path(entry.path)
            if entry.is_symlink():
                if p not in candidates:
                    check(p.resolve(strict=False))
            elif entry.is_dir(follow_symlinks=False):
                stack.append(p)
    # Model workers use paths in argv, open files or mappings. A separate
    # desktop cannot acquire the store lease during this scan.
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit() or int(proc.name) == os.getpid():
            continue
        try:
            if proc.stat().st_uid != os.getuid():
                continue
            for name in ("cwd", "exe"):
                try:
                    check(Path(os.readlink(proc / name)).resolve(strict=False))
                except OSError:
                    pass
            for fd in (proc / "fd").iterdir():
                try:
                    check(Path(os.readlink(fd)).resolve(strict=False))
                except OSError:
                    pass
            args = (proc / "cmdline").read_bytes().split(b"\0")
            for arg in args:
                value = os.fsdecode(arg)
                if str(anchor) in value:
                    value = value.replace(str(anchor), str(root))
                for candidate in candidates:
                    if str(candidate) in value:
                        blocked.add(candidate)
            for line in (proc / "maps").read_text(errors="replace").splitlines():
                parts = line.split(maxsplit=5)
                if len(parts) == 6 and parts[5].startswith("/"):
                    path = parts[5].removesuffix(" (deleted)")
                    if str(root) in path or str(anchor) in path:
                        check(Path(path).resolve(strict=False))
        except OSError:
            # The process may have exited between reads.
            continue
    return blocked


def remove(root, path):
    if not contained(root, path) or path.is_symlink():
        raise ValueError(f"Refusing to remove a non-owned path: {path}")
    if path.is_dir():
        shutil.rmtree(path)
    elif path.is_file():
        path.unlink()


def perform(root, anchor, now, grace):
    removed = []
    plans = {}
    released_tools = set()
    blocked = []
    for location, staging in locations(root):
        policy_path = location / "lifecycle.json"
        if not policy_path.is_file() or policy_path.is_symlink():
            continue
        try:
            policy = json.loads(policy_path.read_text())
            if not isinstance(policy.get("owned"), bool) or not isinstance(policy.get("slot"), str):
                continue
            active = pointer(location, "active")
            pending = pointer(location, "pending")
            if active and not (active / ".verified").is_file():
                continue
        except (OSError, ValueError):
            continue
        if not policy["owned"] and active is None:
            continue
        release = (location / "released").is_file() and policy["owned"] and not attached(root, location, staging)
        if release:
            released_tools.add(location.parent.name)
        if pending and pending == active:
            # Publication succeeded before the pending marker was cleared.
            # The active pointer is authoritative.
            (location / "pending").unlink(missing_ok=True)
            pending = None
        last_attempt = location / "last-attempt"
        expired = pending and stale(last_attempt if last_attempt.exists() else pending, now, grace)
        if expired and active is None and policy["owned"]:
            (location / "released").touch()
            released_tools.add(location.parent.name)
        for generation in (location / "generations").glob("install-*"):
            if generation.is_symlink() or not generation.is_dir() or not INSTALL_NAME.fullmatch(generation.name):
                continue
            markers = []
            if generation == active:
                if not release:
                    continue
                markers.append("active")
            if generation == pending:
                # Recent interrupted setups remain resumable, unless a
                # local staging installation was explicitly uninstalled.
                if not expired and not (staging and release):
                    continue
                markers.append("pending")
            plans[generation] = (location, markers)
    # Old partial transfers are safe to discard after the retry window.
    temporary = []
    cache = root / "uv/cache"
    for path in [*cache.glob(".tmp*"), *cache.glob("builds-v0/.tmp*"), *cache.glob("sdists-v*/.tmp*")]:
        if path.is_dir() and not path.is_symlink() and stale(path, now, grace):
            if all(stale(p, now, grace) for p in path.rglob("*") if p.is_file() and not p.is_symlink()):
                temporary.append(path)
    for base in [root / "assets", *root.glob("profiles/*/staging/flux2-cache")]:
        for path in base.rglob("*"):
            partial = path.name.endswith((".incomplete", ".partial")) or (
                path.parent == root / "assets/audio-translation" and path.name.startswith(".download-")) or (
                path.parent == root / "assets/omnivoice-q8" and re.fullmatch(r"tmp[a-z0-9_]{8}", path.name))
            if partial and path.is_file() and not path.is_symlink() and stale(path, now, grace):
                temporary.append(path)
    blocked_paths = references(root, set(plans) | set(temporary), anchor)
    for path, (location, markers) in plans.items():
        if path in blocked_paths:
            blocked.append(str(path.relative_to(root)))
            continue
        # Clear pointers before removing contents; an interruption leaves an
        # unreferenced directory that the next maintenance pass can finish.
        for marker in markers:
            (location / marker).unlink(missing_ok=True)
        remove(root, path)
        removed.append(str(path.relative_to(root)))
    for path in temporary:
        if path not in blocked_paths and path.exists():
            remove(root, path)
            removed.append(str(path.relative_to(root)))
        elif path in blocked_paths:
            blocked.append(str(path.relative_to(root)))
    # Every active, pending or even legacy generation protects its tool cache.
    installed = {loc.parent.name for loc, _ in locations(root) if any((loc / "generations").glob("install-*"))}
    caches = set()
    for tool in released_tools - installed:
        caches.update(root / name for name in TOOL_CACHES.get(tool, []))
        if tool in ("wan21", "wan22") and not {"wan21", "wan22"} & installed:
            caches.add(root / "assets/wan")
    # Staging FLUX caches are private to their staging profile, even when
    # production or a different staging profile still uses FLUX.
    for location, staging in locations(root):
        if staging and location.parent.name == "flux2" and (location / "released").exists():
            tool_dir = location.parent
            if not any(tool_dir.glob("*/generations/install-*")):
                caches.add(tool_dir.parent.parent / "flux2-cache")
    caches = {p for p in caches if p.is_dir() and not p.is_symlink() and contained(root, p)}
    cache_refs = references(root, caches, anchor)
    for path in caches:
        if path in cache_refs:
            blocked.append(str(path.relative_to(root)))
            continue
        remove(root, path)
        removed.append(str(path.relative_to(root)))
    # Hardlink counts protect model bytes even when another checkout or a
    # Windows installation has a link. Symlink consumers also protect blobs.
    orphans = {p for p in (root / "assets/sha256").glob("*") if HASH_NAME.fullmatch(p.name) and not p.is_symlink() and p.is_file() and p.stat().st_nlink == 1}
    orphan_refs = references(root, orphans, anchor)
    blocked.extend(str(path.relative_to(root)) for path in orphan_refs)
    for path in orphans - orphan_refs:
        if path.stat().st_nlink == 1:
            remove(root, path)
            removed.append(str(path.relative_to(root)))
    return {"removed": removed, "blocked": blocked, "deferred": False}


def prune_packages(root, now, grace):
    """Reclaim old package archives only when no cache or runtime uses them.

    uv cache metadata can reference archives without a corresponding symlink.
    Preserve those entries across cache versions and imported installations.
    """
    cache = root / "uv/cache"
    archive = cache / "archive-v0"
    stamp = root / "last-package-prune"
    if not archive.is_dir() or not contained(root, archive):
        return [], None
    if stamp.exists() and not stale(stamp, now, 24 * 60 * 60):
        return [], None
    candidates = {}
    for path in archive.iterdir():
        if not path.is_dir() or path.is_symlink() or not re.fullmatch(r"[A-Za-z0-9_-]{16,32}", path.name):
            continue
        if not stale(path, now, grace):
            continue
        # Any hardlink into an environment keeps the whole wheel available
        # for repair. Recent writes also indicate a live or resumable cache.
        if any(p.is_symlink() or (p.is_file() and (p.stat().st_nlink > 1 or not stale(p, now, grace)))
               for p in path.rglob("*")):
            continue
        candidates[path.name.encode()] = path
    if not candidates:
        stamp.touch()
        return [], None

    # uv versions use a mixture of symlinks and binary HTTP/package metadata
    # containing the archive ID. Scan all metadata versions, regardless of
    # which uv version created them. Keep even a doubtful reference.
    metadata = sorted((p for p in cache.iterdir() if p != archive), key=lambda p: p.name.startswith("simple-"))
    for base in metadata:
        entries = [base] if base.is_file() or base.is_symlink() else base.rglob("*")
        for path in entries:
            if path.is_symlink():
                resolved = path.resolve(strict=False)
                if not contained(root, path):
                    return [], "Package cleanup deferred: cache links to a different store."
                if resolved.is_relative_to(archive):
                    relative = resolved.relative_to(archive)
                    if relative.parts:
                        candidates.pop(relative.parts[0].encode(), None)
                continue
            if not path.is_file() or not candidates:
                continue
            with path.open("rb") as handle:
                tail = b""
                while candidates:
                    chunk = handle.read(1024 * 1024)
                    if not chunk:
                        break
                    payload = tail + chunk
                    for identifier in list(candidates):
                        if identifier in payload:
                            candidates.pop(identifier)
                    tail = payload[-31:]
    paths = set(candidates.values())
    blocked = references(root, paths, root)
    removed = []
    for path in paths - blocked:
        remove(root, path)
        removed.append(str(path.relative_to(root)))
    if not blocked:
        stamp.touch()
    return removed, f"Reclaimed {len(removed)} unreferenced package archives."


def maintain(anchor, now=None, grace=GRACE_SECONDS):
    root = anchor.resolve(strict=True)
    if not root.is_dir() or not any((root / p).is_dir() for p in ("tools", "profiles", "assets", "uv")):
        raise ValueError("Not a managed runtime store")
    lock_path = anchor.parent / ("." + anchor.name + ".xtudio-storage.lock")
    with lock_path.open("a+b") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"removed": [], "blocked": [], "deferred": True}
        now = time.time() if now is None else now
        result = perform(root, anchor, now, grace)
        package_paths, package_result = prune_packages(root, now, grace)
        result["removed"].extend(package_paths)
        if package_result:
            result["packageCache"] = package_result
        (root / "last-maintenance").touch()
        if result["blocked"]:
            (root / "maintenance-request").touch()
        else:
            (root / "maintenance-request").unlink(missing_ok=True)
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    args = parser.parse_args()
    staging = os.environ.get("VIDEOMAXXING_STAGING_PROFILE")
    isolated = os.environ.get("XTUDIO_STAGING_RUNTIME_ROOT")
    production = os.environ.get("XTUDIO_PRODUCTION_RUNTIME_ROOT")
    if not production:
        parser.error("The configured production store is required.")
    root = args.root.resolve(strict=True)
    primary = Path(production).resolve()
    if staging:
        if not isolated or root != Path(isolated).resolve(strict=True) or root.is_relative_to(primary) or primary.is_relative_to(root):
            parser.error("The staging store must be separate from the production store.")
    elif isolated or root != primary:
        parser.error("Production maintenance must use the configured production store.")
    print(json.dumps(maintain(args.root)))
