import fcntl
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    "runtime_storage", Path(__file__).resolve().parents[1] / "src-tauri/src/runtime_storage.py")
storage = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(storage)


@unittest.skipUnless(os.name == "posix" and storage.shutil.which("cp"), "Linux storage test")
class RuntimeStorageTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.root = self.base / "old"
        self.root.mkdir()
        (self.root / "assets").mkdir()
        (self.root / "assets/model").write_bytes(b"weights")
        os.link(self.root / "assets/model", self.root / "assets/hardlink")
        (self.root / "assets/absolute").symlink_to(self.root / "assets/model")
        (self.root / "assets/relative").symlink_to("model")

    def tearDown(self):
        self.temp.cleanup()

    def test_move_preserves_paths_and_hardlinks_on_repeated_moves(self):
        first = self.base / "first"
        second = self.base / "second"
        result = storage.move_store(self.root, first)
        self.assertEqual(self.root.resolve(), first)
        self.assertEqual(Path(result["backupPath"]).joinpath("assets/model").read_bytes(), b"weights")
        self.assertEqual((self.root / "assets/absolute").read_bytes(), b"weights")
        self.assertEqual((first / "assets/model").stat().st_ino, (first / "assets/hardlink").stat().st_ino)
        storage.move_store(self.root, second)
        self.assertEqual(self.root.resolve(), second)
        self.assertEqual(first.resolve(), second)
        self.assertEqual((self.root / "assets/relative").read_bytes(), b"weights")

    def test_existing_or_nested_destination_does_not_change_source(self):
        existing = self.base / "existing"
        existing.mkdir()
        (existing / "data").write_text("mine")
        for destination in (existing, self.root / "inside"):
            with self.assertRaises(ValueError):
                storage.move_store(self.root, destination)
        self.assertFalse(self.root.is_symlink())
        self.assertEqual((existing / "data").read_text(), "mine")

    def test_active_desktop_lease_blocks_move(self):
        with storage.lock_path(self.root).open("a+b") as lock:
            fcntl.flock(lock, fcntl.LOCK_SH)
            with self.assertRaisesRegex(RuntimeError, "Close every Xtudio"):
                storage.move_store(self.root, self.base / "new")
        self.assertFalse((self.base / "new").exists())

    def test_inventory_preserves_active_and_pending(self):
        location = self.root / "tools/linux-x86_64/tool/recipe"
        for name in ("active", "pending", "obsolete", "failed"):
            generation = location / "generations" / ("install-" + name)
            generation.mkdir(parents=True)
            if name != "failed":
                (generation / ".verified").touch()
        (location / "active").write_text("install-active")
        (location / "pending").write_text("install-pending")
        candidates = storage.inventory(self.root)["reviewCandidates"]
        self.assertEqual(len(candidates), 2)
        self.assertEqual({Path(item["path"]).name for item in candidates}, {"install-obsolete", "install-failed"})

    def test_unused_store_can_be_configured_before_install(self):
        new = self.base / "new-default"
        self.assertEqual(storage.inventory(new)["allocatedBytes"], 0)
        destination = self.base / "chosen-storage"
        storage.move_store(new, destination)
        self.assertEqual(new.resolve(), destination)

    def test_reclaimable_size_accounts_for_shared_links(self):
        generation = self.root / "tools/linux-x86_64/tool/recipe/generations/install-old"
        generation.mkdir(parents=True)
        os.link(self.root / "assets/model", generation / "model")
        report = storage.inventory(self.root)
        self.assertGreater(report["reviewCandidates"][0]["allocatedBytes"], 0)
        self.assertEqual(report["reviewCandidates"][0]["reclaimableBytes"], 0)

    def test_verification_rejects_corrupted_copy(self):
        dest = self.base / "different"
        storage.shutil.copytree(self.root, dest, symlinks=True)
        (dest / "assets/model").write_bytes(b"corrupt")
        with self.assertRaises(RuntimeError):
            storage.verify_copy(self.root, dest)


if __name__ == "__main__":
    unittest.main()
