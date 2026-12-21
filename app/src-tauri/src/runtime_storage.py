"""Move a managed Linux runtime store while preserving its existing absolute paths."""
import argparse
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile

AT_FDCWD = -100
RENAME_NOREPLACE = 1
RENAME_EXCHANGE = 2


def rename_linux(source, destination, flags):
    libc = ctypes.CDLL(None, use_errno=True)
    rename = libc.renameat2
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    if rename(AT_FDCWD, os.fsencode(source), AT_FDCWD, os.fsencode(destination), flags):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), str(destination))


def entries(root):
    """Include symlinks without traversing them."""
    def read_error(error):
        raise error
    for current, dirs, files in os.walk(root, followlinks=False, onerror=read_error):
        for name in sorted(dirs + files):
            path = Path(current) / name
            yield path.relative_to(root), path.lstat()


def disk_usage(root):
    seen = set()
    logical = allocated = 0
    for _, info in entries(root):
        if not stat.S_ISREG(info.st_mode):
            continue
        inode = (info.st_dev, info.st_ino)
        if inode in seen:
            continue
        seen.add(inode)
        logical += info.st_size
        allocated += info.st_blocks * 512
    return logical, allocated


def valid_store(anchor):
    if not anchor.is_absolute():
        raise ValueError("The runtime store must have an absolute path.")
    root = anchor.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("The runtime store is not a directory.")
    if not any((root / name).is_dir() for name in ("tools", "assets", "uv", "profiles")):
        if any(root.iterdir()):
            raise ValueError("The selected directory is not an Xtudio runtime store.")
    return root


def lock_path(anchor):
    return anchor.parent / ("." + anchor.name + ".xtudio-storage.lock")


def generation_candidates(root):
    locations = list(root.glob("tools/*/*/*/generations"))
    locations += list(root.glob("profiles/*/*/*/*/*/generations"))
    result = []
    for generations in sorted(locations):
        if generations.is_symlink() or not generations.is_dir():
            continue
        referenced = set()
        for pointer in ("active", "pending"):
            marker = generations.parent / pointer
            if marker.exists():
                name = marker.read_text().strip()
                if not name.startswith("install-") or "/" in name or name not in {p.name for p in generations.iterdir()}:
                    # An invalid pointer is an ambiguous installation, so keep its contents.
                    referenced = None
                    break
                referenced.add(name)
        if referenced is None:
            continue
        for path in sorted(generations.iterdir()):
            if path.is_symlink() or not path.is_dir() or not path.name.startswith("install-") or path.name in referenced:
                continue
            _, allocated = disk_usage(path)
            verified = (path / ".verified").is_file()
            result.append({
                "path": str(path.relative_to(root)),
                "allocatedBytes": allocated,
                "verified": verified,
                "reason": ("Verified generation with no active or pending pointer; review rollback and references."
                           if verified else "Incomplete generation with no active or pending pointer; review recovery needs."),
            })
    return result


def candidate_reclaimable(root, candidates):
    """Count only links that would all be removed by this candidate set."""
    inodes = {}
    for candidate in candidates:
        local = {}
        for _, info in entries(root / candidate["path"]):
            if stat.S_ISREG(info.st_mode):
                key = (info.st_dev, info.st_ino)
                count, _, _ = local.get(key, (0, 0, 0))
                local[key] = (count + 1, info.st_nlink, info.st_blocks * 512)
        candidate["reclaimableBytes"] = sum(blocks for count, links, blocks in local.values() if count == links)
        for key, (count, links, blocks) in local.items():
            previous, _, _ = inodes.get(key, (0, 0, 0))
            inodes[key] = (previous + count, links, blocks)
    return sum(blocks for count, links, blocks in inodes.values() if count == links)


def inventory(anchor):
    if not anchor.exists() and not anchor.is_symlink() and anchor.is_absolute():
        parent = next((p for p in anchor.parents if p.is_dir()), None)
        if parent is None:
            raise ValueError("The runtime storage parent is unavailable.")
        return {"logicalPath": str(anchor), "physicalPath": str(anchor),
                "logicalBytes": 0, "allocatedBytes": 0, "availableBytes": shutil.disk_usage(parent).free,
                "reviewCandidates": [], "reviewReclaimableBytes": 0}
    root = valid_store(anchor)
    logical, allocated = disk_usage(root)
    candidates = generation_candidates(root)
    reclaimable = candidate_reclaimable(root, candidates)
    return {
        "logicalPath": str(anchor),
        "physicalPath": str(root),
        "logicalBytes": logical,
        "allocatedBytes": allocated,
        "availableBytes": shutil.disk_usage(root).free,
        "reviewCandidates": candidates,
        "reviewReclaimableBytes": reclaimable,
    }


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").digest()


def verify_copy(source, destination):
    """Verify contents, permissions, symbolic and hard-link relationships."""
    verified = {}
    files = 0
    for relative, original in entries(source):
        old, new = source / relative, destination / relative
        copied = new.lstat()
        if original.st_mode != copied.st_mode:
            raise RuntimeError(f"Different file mode at {relative}")
        if stat.S_ISLNK(original.st_mode):
            if os.readlink(old) != os.readlink(new):
                raise RuntimeError(f"Different symbolic link at {relative}")
        elif stat.S_ISREG(original.st_mode):
            key = (original.st_dev, original.st_ino)
            copy_key = (copied.st_dev, copied.st_ino)
            if original.st_size != copied.st_size:
                raise RuntimeError(f"Different file size at {relative}")
            if key in verified:
                if verified[key] != copy_key:
                    raise RuntimeError(f"Hard link was not preserved at {relative}")
            else:
                if digest(old) != digest(new):
                    raise RuntimeError(f"Checksum mismatch at {relative}")
                verified[key] = copy_key
            files += 1
        elif not stat.S_ISDIR(original.st_mode):
            raise RuntimeError(f"Unsupported special file at {relative}")
    if sum(1 for _ in entries(source)) != sum(1 for _ in entries(destination)):
        raise RuntimeError("The copied store has a different number of entries.")
    return files


def sync_directory(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def move_store(anchor, target):
    """Copy, verify and atomically redirect the old physical directory.

    The logical location remains stable, including in Python shebangs and absolute
    model links. A backup is retained beside the previous physical location.
    """
    with lock_path(anchor).open("a+b") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise RuntimeError("Close every Xtudio instance using this runtime store before moving it.") from exc

        if not anchor.exists() and not anchor.is_symlink() and anchor.is_absolute():
            anchor.mkdir(mode=0o700)
        source = valid_store(anchor)
        if not target.is_absolute() or target.name in ("", ".", ".."):
            raise ValueError("Choose an absolute destination for the new store.")
        target = target.parent.resolve(strict=True) / target.name
        if target.exists() or target.is_symlink():
            raise ValueError("Choose a new folder name in an existing destination directory.")
        if target.is_relative_to(source) or source.is_relative_to(target):
            raise ValueError("The destination must be outside the current store.")
        logical, _ = disk_usage(source)
        if shutil.disk_usage(target.parent).free < logical:
            raise RuntimeError("The destination does not have enough free space for the runtime store.")

        # Both temporary directories are on their respective destination filesystems.
        with tempfile.TemporaryDirectory(prefix=".xtudio-copy-", dir=target.parent) as temp:
            candidate = Path(temp) / "store"
            candidate.mkdir(mode=0o700)
            subprocess.run(["cp", "-a", "--reflink=auto", str(source) + "/.", str(candidate)], check=True)
            files = verify_copy(source, candidate)
            fd = os.open(candidate, os.O_RDONLY | os.O_DIRECTORY)
            try:
                libc = ctypes.CDLL(None, use_errno=True)
                if libc.syncfs(fd):
                    error = ctypes.get_errno()
                    raise OSError(error, os.strerror(error), str(candidate))
            finally:
                os.close(fd)
            # Publish the verified copy without replacing an existing path.
            rename_linux(candidate, target, RENAME_NOREPLACE)
            sync_directory(target.parent)

        backup_parent = Path(tempfile.mkdtemp(prefix=".xtudio-runtime-backup-", dir=source.parent))
        backup = backup_parent / "previous"
        backup.symlink_to(target, target_is_directory=True)
        try:
            # One atomic exchange, across paths on the SAME old filesystem. The
            # symlink redirects existing environments to the new physical drive.
            rename_linux(source, backup, RENAME_EXCHANGE)
        except OSError:
            backup.unlink()
            backup_parent.rmdir()
            raise
        sync_directory(source.parent)
        sync_directory(backup_parent)
        if anchor.resolve(strict=True) != target:
            # Restore the original directory atomically if resolution is wrong.
            rename_linux(source, backup, RENAME_EXCHANGE)
            raise RuntimeError("The new store did not resolve from the original path.")
        return {"logicalPath": str(anchor), "physicalPath": str(target),
                "backupPath": str(backup), "verifiedFiles": files, "copiedBytes": logical}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("inventory")
    move = sub.add_parser("move")
    move.add_argument("destination", type=Path)
    args = parser.parse_args()
    try:
        result = inventory(args.root) if args.action == "inventory" else move_store(args.root, args.destination)
        print(json.dumps(result, indent=2))
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Xtudio runtime storage: {error}\n")


if __name__ == "__main__":
    main()
