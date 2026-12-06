import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { GenerationResult } from "@/hooks/use-audio-generation";
import type { AudioStemOutput } from "@/components/previews/audio-stem-tracks";

export type ComparisonSlot = "a" | "b" | "reference";
export type ComparisonSource = { path: string; label: string; duration: number; channels: number; sampleRate: number };
type SavedComparison = { sources: (ComparisonSource & { slot: ComparisonSlot })[]; enabled: ComparisonSlot[]; speed: number; loopPlayback: boolean; projectPath: string };
const slots: ComparisonSlot[] = ["reference", "a", "b"];
export function useAudioComparison(appendLog: (message: string) => void) {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<Partial<Record<ComparisonSlot, ComparisonSource>>>({});
  const [enabled, setEnabled] = useState<ComparisonSlot[]>(["a"]);
  const [speed, setSpeed] = useState(1);
  const [loopPlayback, setLoopPlayback] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [projectPath, setProjectPath] = useState("");
  const outputs = useMemo<AudioStemOutput[]>(() => slots.flatMap(slot => {
    const source = sources[slot];
    return source ? [{ id: slot, path: source.path, label: slot === "reference" ? "Reference" : `${slot.toUpperCase()} · ${source.label}`,
      details: `${source.duration.toFixed(2)} s · ${source.channels === 1 ? "Mono" : `${source.channels} channels`} · ${source.sampleRate / 1000} kHz` }] : [];
  }), [sources]);
  async function inspect(path: string, label?: string) {
    const source = await invoke<ComparisonSource>("inspect_audio_comparison_source", { path });
    return { ...source, label: label || source.label };
  }
  async function begin(candidates: { slot: ComparisonSlot; path: string; label?: string }[] = []) {
    setError(""); setOpen(true); setBusy(true);
    try {
      const entries = await Promise.all(candidates.map(async c => [c.slot, await inspect(c.path, c.label)] as const));
      if (entries.length) { setSources(old => ({ ...old, ...Object.fromEntries(entries) })); setEnabled(["a"]); setRevision(v => v + 1); setProjectPath(""); }
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function choose(slot: ComparisonSlot) {
    try {
      const path = await openDialog({ multiple: false, filters: [{ name: "Audio WAV or generated project", extensions: ["wav", "json"] }] });
      if (typeof path !== "string") return;
      setBusy(true); setError("");
      let audioPath = path;
      if (/\.json$/i.test(path)) {
        const project = await invoke<GenerationResult>("open_audio_generation_project", { path });
        audioPath = project.outputs[0].path;
      }
      const source = await inspect(audioPath);
      setSources(old => ({ ...old, [slot]: source })); setProjectPath(""); setRevision(v => v + 1);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function openProject() {
    try {
      const path = await openDialog({ multiple: false, filters: [{ name: "Audio comparison project", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      setBusy(true); setError("");
      const result = await invoke<SavedComparison>("open_audio_comparison_project", { path });
      apply(result);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  function apply(result: SavedComparison) {
    setSources(Object.fromEntries(result.sources.map(s => [s.slot, s]))); setEnabled(result.enabled);
    setSpeed(result.speed); setLoopPlayback(result.loopPlayback); setProjectPath(result.projectPath); setRevision(v => v + 1);
  }
  async function saveProject() {
    try {
      const directory = await openDialog({ directory: true, multiple: false, title: "Save audio comparison in folder" });
      if (typeof directory !== "string") return;
      setBusy(true); setError("");
      const result = await invoke<SavedComparison>("save_audio_comparison_project", { sources: slots.flatMap(slot => sources[slot] ? [{ slot, ...sources[slot] }] : []), enabled, speed, loopPlayback, directory });
      apply(result); appendLog(`Saved audio comparison: ${result.projectPath}`);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  function clearReference() {
    setSources(old => { const next = { ...old }; delete next.reference; return next; });
    setEnabled(old => old.filter(slot => slot !== "reference")); setRevision(v => v + 1); setProjectPath("");
  }
  return { open, setOpen, begin, sources, outputs, enabled, setEnabled: (values: string[]) => setEnabled(values as ComparisonSlot[]), speed, setSpeed, loopPlayback, setLoopPlayback, error, busy, revision, projectPath, choose, openProject, saveProject, clearReference };
}
export type AudioComparison = ReturnType<typeof useAudioComparison>;
