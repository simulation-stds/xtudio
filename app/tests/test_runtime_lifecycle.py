import fcntl
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

SPEC = importlib.util.spec_from_file_location(
    "runtime_lifecycle", Path(__file__).resolve().parents[1] / "src-tauri/src/runtime_lifecycle.py")
lifecycle = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lifecycle)


class RuntimeLifecycleTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "isolated"
        (self.root / "assets").mkdir(parents=True)
        self.now = time.time()

    def install(self, tool, recipe="recipe", profile=None, owned=True):
        base = self.root / "tools" if profile is None else self.root / "profiles" / profile / "staging"
        location = base / "linux-test" / tool / recipe
        active = location / "generations/install-first"
        active.mkdir(parents=True)
        (active / ".verified").touch()
        (location / "active").write_text(active.name)
        (location / "lifecycle.json").write_text(json.dumps({"slot": tool, "owned": owned}))
        if profile:
            (location / "attached").write_text("staging")
        return location, active

    def collect(self):
        return lifecycle.maintain(self.root, self.now)

    def release(self, location):
        (location / "attached").unlink(missing_ok=True)
        (location / "released").touch()

    def age(self, path):
        old = self.now - lifecycle.GRACE_SECONDS - 10
        os.utime(path, (old, old))

    def test_update_retry_and_temp_cleanup(self):
        location, old = self.install("audio-qwen_06", profile="test")
        pending = location / "generations/install-next"
        pending.mkdir()
        (location / "pending").write_text(pending.name)
        (location / "last-attempt").touch()
        self.collect()
        self.assertTrue(old.exists())
        self.assertTrue(pending.exists())
        (pending / ".verified").touch()
        (location / "active").write_text(pending.name)
        self.collect()
        self.assertFalse(old.exists())
        self.assertTrue(pending.exists())
        self.assertFalse((location / "pending").exists())
        interrupted = location / "generations/install-interrupted"
        interrupted.mkdir()
        (location / "pending").write_text(interrupted.name)
        self.age(location / "last-attempt")
        partial = self.root / "assets/download.incomplete"
        partial.touch()
        self.age(partial)
        recent = self.root / "assets/recent.incomplete"
        recent.touch()
        uv = self.root / "uv/cache/.tmp-abandoned"
        uv.mkdir(parents=True)
        self.age(uv)
        self.collect()
        self.assertFalse(interrupted.exists())
        self.assertFalse(partial.exists())
        self.assertFalse(uv.exists())
        self.assertTrue(recent.exists())
        self.assertTrue(pending.exists())

    def test_abandoned_first_install_recovers_its_cache(self):
        location, pending = self.install("audio-qwen_06", profile="test")
        (location / "active").unlink()
        (location / "attached").unlink()
        (pending / ".verified").unlink()
        (location / "pending").write_text(pending.name)
        self.age(pending)
        cache = self.root / lifecycle.TOOL_CACHES["audio-qwen_06"][0]
        cache.mkdir(parents=True)
        self.collect()
        self.assertFalse(pending.exists())
        self.assertFalse(cache.exists())

    def test_known_interrupted_native_downloads_are_reclaimed(self):
        cache = self.root / "assets/audio-translation"
        cache.mkdir()
        stale = cache / ".download-abandoned"
        stale.touch()
        self.age(stale)
        valid = cache / "weights.gguf"
        valid.touch()
        self.age(valid)
        self.collect()
        self.assertFalse(stale.exists())
        self.assertTrue(valid.exists())

    def test_release_keeps_other_profiles_slots_and_shared_weights(self):
        first, active = self.install("audio-qwen_06", profile="test")
        second, other = self.install("audio-qwen_clone_06", profile="test")
        blob = self.root / "assets/sha256" / ("a" * 64)
        blob.parent.mkdir()
        blob.write_bytes(b"tokenizer")
        os.link(blob, active / "weight")
        os.link(blob, other / "weight")
        cache1 = self.root / lifecycle.TOOL_CACHES["audio-qwen_06"][0]
        cache2 = self.root / lifecycle.TOOL_CACHES["audio-qwen_clone_06"][0]
        for cache in [cache1, cache2]:
            cache.mkdir(parents=True)
            os.link(blob, cache / "weights")
        legacy, preserved = self.install("whisperx", owned=False)
        self.release(legacy)
        self.release(first)
        self.collect()
        self.assertFalse(active.exists())
        self.assertFalse(cache1.exists())
        self.assertTrue(blob.exists())
        self.assertTrue(cache2.exists())
        self.assertTrue(other.exists())
        self.assertTrue(preserved.exists())
        self.release(second)
        self.collect()
        self.assertFalse(other.exists())
        self.assertFalse(cache2.exists())
        self.assertFalse(blob.exists())
        self.assertTrue(preserved.exists())

    def test_last_primary_owner_and_shared_tool_cache(self):
        location, active = self.install("whisperx", "cuda")
        other, second = self.install("whisperx", "cpu")
        first_owner = self.root / "profiles/first/dev/linux-test/whisperx/cuda"
        second_owner = self.root / "profiles/second/staging/linux-test/whisperx/cuda"
        for owner in [first_owner, second_owner]:
            owner.mkdir(parents=True)
            (owner / "attached").write_text("primary")
        cache = self.root / lifecycle.TOOL_CACHES["whisperx"][0]
        cache.mkdir()
        self.release(location)
        self.release(first_owner)
        self.collect()
        self.assertTrue(active.exists())
        self.release(second_owner)
        self.collect()
        self.assertFalse(active.exists())
        self.assertTrue(cache.exists())
        self.release(other)
        self.collect()
        self.assertFalse(second.exists())
        self.assertFalse(cache.exists())

    def test_active_desktop_and_symlink_consumer_defer_cleanup(self):
        location, active = self.install("test", profile="stage")
        self.release(location)
        lock_path = self.root.parent / ("." + self.root.name + ".xtudio-storage.lock")
        with lock_path.open("a+b") as lock:
            fcntl.flock(lock, fcntl.LOCK_SH)
            self.assertTrue(self.collect()["deferred"])
        consumer = self.root / "assets/consumer"
        consumer.symlink_to(active)
        self.assertTrue(self.collect()["blocked"])
        self.assertTrue(active.exists())
        self.assertTrue((self.root / "maintenance-request").exists())
        consumer.unlink()
        self.collect()
        self.assertFalse(active.exists())
        self.assertFalse((self.root / "maintenance-request").exists())

    def package_archive(self, identifier):
        path = self.root / "uv/cache/archive-v0" / identifier
        path.mkdir(parents=True)
        (path / "package.py").write_bytes(b"package")
        self.age(path / "package.py")
        self.age(path)
        return path

    def test_orphan_package_prune_preserves_all_metadata_and_runtime_references(self):
        referenced = self.package_archive("http-reference-00001")
        linked = self.package_archive("link-reference-00001")
        installed = self.package_archive("hardlink-reference-01")
        orphan = self.package_archive("orphaned-archive-001")
        recent = self.package_archive("recent-archive-00001")
        (recent / "package.py").touch()
        cache = self.root / "uv/cache"
        metadata = cache / "wheels-v7/pypi"
        metadata.mkdir(parents=True)
        (metadata / "download.http").write_bytes(b"\x00\x10" + referenced.name.encode() + b"\x01")
        (metadata / "package").symlink_to(linked)
        os.link(installed / "package.py", self.root / "assets/installed.py")
        result = self.collect()
        self.assertIn(str(orphan.relative_to(self.root)), result["removed"])
        self.assertFalse(orphan.exists())
        for protected in [referenced, linked, installed, recent]:
            self.assertTrue(protected.exists())

    def test_package_prune_defers_when_imported_cache_links_escape(self):
        orphan = self.package_archive("orphaned-archive-001")
        cache = self.root / "uv/cache"
        external = self.root.parent / "other-store"
        external.mkdir()
        link = cache / "old-link"
        link.symlink_to(external)
        result = self.collect()
        self.assertIn("deferred", result["packageCache"])
        self.assertTrue(orphan.exists())
        self.assertFalse((self.root / "last-package-prune").exists())
        link.unlink()
        self.collect()
        self.assertFalse(orphan.exists())
        self.assertTrue((self.root / "last-package-prune").exists())
        self.assertTrue(external.exists())

    def test_cli_must_have_disjoint_explicit_staging_store(self):
        environment = os.environ.copy()
        for key in ["VIDEOMAXXING_STAGING_PROFILE", "XTUDIO_STAGING_RUNTIME_ROOT", "XTUDIO_PRODUCTION_RUNTIME_ROOT"]:
            environment.pop(key, None)
        command = [sys.executable, SPEC.origin, "--root", str(self.root)]
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        environment.update(VIDEOMAXXING_STAGING_PROFILE="test", XTUDIO_STAGING_RUNTIME_ROOT=str(self.root), XTUDIO_PRODUCTION_RUNTIME_ROOT=str(self.root))
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "last-maintenance").exists())
        environment["XTUDIO_PRODUCTION_RUNTIME_ROOT"] = str(self.root.parent / "production")
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertTrue((self.root / "last-maintenance").exists())

    def test_production_maintenance_preserves_preexisting_publications(self):
        legacy, active = self.install("audio-qwen_06")
        (legacy / "lifecycle.json").unlink()
        pending = legacy / "generations/install-legacy-pending"
        pending.mkdir()
        (legacy / "pending").write_text(pending.name)
        self.age(pending)
        new, retired = self.install("audio-qwen_clone_06", "new")
        self.release(new)
        environment = os.environ.copy()
        for key in ["VIDEOMAXXING_STAGING_PROFILE", "XTUDIO_STAGING_RUNTIME_ROOT"]:
            environment.pop(key, None)
        environment["XTUDIO_PRODUCTION_RUNTIME_ROOT"] = str(self.root)
        command = [sys.executable, SPEC.origin, "--root", str(self.root)]
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertTrue(active.exists())
        self.assertTrue(pending.exists())
        self.assertFalse(retired.exists())
        self.assertEqual((legacy / "active").read_text(), active.name)
        environment["VIDEOMAXXING_STAGING_PROFILE"] = "shared-stage"
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        environment.pop("VIDEOMAXXING_STAGING_PROFILE")
        environment["XTUDIO_PRODUCTION_RUNTIME_ROOT"] = str(self.root.parent / "different")
        result = subprocess.run(command, env=environment, capture_output=True)
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
