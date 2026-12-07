import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { useAudioLibrary, type SavedVoice } from "@/hooks/use-audio-library";
import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { fileName } from "@/lib/media-utils";

export const generationModels = {
  qwen_06: "0.6B CustomVoice · Preset voices",
  qwen_clone_06: "0.6B Base · Voice cloning",
  qwen_17: "1.7B CustomVoice · Preset voices and instructions",
  qwen_clone_17: "1.7B Base · Voice cloning",
  qwen_design: "1.7B VoiceDesign · Voice description",
  stable_audio: "Stable Audio Open Small",
} as const;
export const generationVariantTitles = {
  qwen_06: "Qwen3-TTS · 0.6B CustomVoice",
  qwen_17: "Qwen3-TTS · 1.7B CustomVoice",
  qwen_clone_06: "Qwen3-TTS · 0.6B Base",
  qwen_clone_17: "Qwen3-TTS · 1.7B Base",
  qwen_design: "Qwen3-TTS · 1.7B VoiceDesign",
  stable_audio: "Stable Audio Open Small",
} as const;
export type GenerationModel = keyof typeof generationModels;
export type VoiceMode = "preset" | "clone" | "design";
export type GenerationOptions = {
  model: GenerationModel;
  prompt: string;
  outputName: string;
  language: string;
  speaker: string;
  instruction: string;
  referencePath: string;
  referenceText: string;
  duration: number;
  variations: number;
  seed: number | null;
  temperature: number | null;
  topP: number | null;
  repetitionPenalty: number | null;
};
export type GenerationOutput = { label: string; path: string; seed: number };
export type GenerationResult = {
  options: GenerationOptions;
  outputs: GenerationOutput[];
  projectPath: string;
};
type Status = { installed: boolean; hasFiles: boolean; path: string };
const initial = (effects = false): GenerationOptions => ({
  model: effects ? "stable_audio" : "qwen_06",
  prompt: "",
  outputName: effects ? "sound_effect.wav" : "voice.wav",
  language: "English",
  speaker: "Ryan",
  instruction: "",
  referencePath: "",
  referenceText: "",
  duration: 5,
  variations: 1,
  seed: null,
  temperature: null,
  topP: null,
  repetitionPenalty: null,
});
export const isAudioGeneration = (action: string) =>
  action === "generate_voice" || action === "sound_effects";

export function useAudioGeneration({
  action,
  visible,
  jobs,
  activeJobs,
  appendLog,
  loadPreview,
}: {
  action: string;
  visible: boolean;
  jobs: JobTracker;
  activeJobs: RunningJob[];
  appendLog: (message: string) => void;
  loadPreview: (path: string) => Promise<void>;
}) {
  const [reuseError, setReuseError] = useState("");
  const [voice, setVoice] = useState(initial);
  const [effects, setEffects] = useState(() => initial(true));
  const sound = action === "sound_effects";
  const options = sound ? effects : voice;
  const library = useAudioLibrary(sound, visible);
  const [enabledTakes, setEnabledTakes] = useState<string[]>([]);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("preset");
  const [results, setResults] = useState<
    Partial<Record<"voice" | "effects", GenerationResult>>
  >({});
  const [review, setReview] = useState(false);
  const [take, setTake] = useState(0);
  const [error, setError] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const [statuses, setStatuses] = useState<
    Partial<Record<GenerationModel, Status>>
  >({});
  const [setupErrors, setSetupErrors] = useState<
    Partial<Record<GenerationModel, string>>
  >({});
  const [busy, setBusy] = useState<GenerationModel>();
  const [setupStep, setSetupStep] = useState("");
  const [setupJob, setSetupJob] = useState("");
  const guard = useRef(false);
  const activeAction = useRef(action);
  activeAction.current = action;
  useEffect(() => {
    setReview(false);
    setError("");
    setCancelled(false);
  }, [action]);
  useEffect(() => {
    if (!/Linux/i.test(navigator.userAgent)) return;
    const model = visible && action === "generate_voice" ? options.model : null;
    void invoke("set_audio_generation_context", { model }).catch((e) => appendLog(`Audio runtime: ${String(e)}`));
  }, [visible, action, options.model, appendLog]);
  useEffect(() => () => {
    if (/Linux/i.test(navigator.userAgent)) void invoke("set_audio_generation_context", { model: null }).catch(() => {});
  }, []);
  const result = results[sound ? "effects" : "voice"];
  useEffect(() => {
    if (result) setEnabledTakes(previous => previous.some(path => result.outputs.some(t => t.path === path)) ? previous : [result.outputs[0].path]);
  }, [result?.projectPath]);
  const running = activeJobs.find(
    (job) =>
      job.category === "audio" &&
      job.action === action &&
      job.source === "generation",
  );
  const generating = activeJobs.some(
    (job) =>
      job.category === "audio" &&
      (isAudioGeneration(job.action) || job.action === "voice_sample"),
  );
  const update = (patch: Partial<GenerationOptions>) =>
    (sound ? setEffects : setVoice)((old) => ({ ...old, ...patch }));
  const refresh = useCallback(async (model: GenerationModel) => {
    try {
      const status = await invoke<Status>("audio_generation_status", { model });
      setStatuses((previous) => ({ ...previous, [model]: status }));
      setSetupErrors((previous) => ({ ...previous, [model]: undefined }));
    } catch (e) {
      setSetupErrors((previous) => ({ ...previous, [model]: String(e) }));
    }
  }, []);
  useEffect(() => {
    if (isAudioGeneration(action)) void refresh(options.model);
  }, [action, options.model, refresh]);
  useEffect(() => {
    if (!busy) return;
    const unlisten = listen<{ stage: string; message: string }>(
      "upscale-progress",
      ({ payload }) => {
        if (
          payload.stage ===
          (busy === "stable_audio" ? "Stable Audio Open Small" : "Qwen3-TTS")
        )
          setSetupStep(payload.message);
      },
    );
    return () => {
      void unlisten.then((fn) => fn()).catch(() => {});
    };
  }, [busy]);
  function mode(value: VoiceMode) {
    setSelectedVoice("");
    setReuseError("");
    setVoiceMode(value);
    setVoice((old) => ({
      ...old,
      model:
        value === "clone"
          ? "qwen_clone_06"
          : value === "design"
            ? "qwen_design"
            : "qwen_06",
      instruction: "",
    }));
    setError("");
  }
  async function manage(model: GenerationModel, uninstall: boolean) {
    if (guard.current) return;
    guard.current = true;
    setBusy(model);
    setSetupStep("");
    setSetupErrors((old) => ({ ...old, [model]: undefined }));
    const id = crypto.randomUUID();
    setSetupJob(id);
    try {
      const status = await invoke<Status>("manage_audio_generation", {
        model,
        uninstall,
        jobId: id,
      });
      setStatuses((old) => ({ ...old, [model]: status }));
      if (!uninstall && model !== "stable_audio") {
        setVoice((old) => ({
          ...old,
          model,
          instruction: model === "qwen_06" ? "" : old.instruction,
        }));
        setVoiceMode(
          model.includes("clone")
            ? "clone"
            : model === "qwen_design"
              ? "design"
              : "preset",
        );
      }
    } catch (e) {
      await refresh(model);
      setSetupErrors((old) => ({ ...old, [model]: String(e) }));
    } finally {
      setBusy(undefined);
      setSetupJob("");
      guard.current = false;
    }
  }
  async function chooseReference() {
    try {
      const path = await open({
        multiple: false,
        filters: [
          {
            name: "Reference audio",
            extensions: ["wav", "mp3", "flac", "m4a", "ogg", "opus"],
          },
        ],
      });
      if (typeof path === "string") { setSelectedVoice(""); update({ referencePath: path }); }
    } catch (e) {
      setError(String(e));
    }
  }
  async function run() {
    if (guard.current || generating) return;
    guard.current = true;
    setReuseError("");
    setError("");
    setCancelled(false);
    const key = sound ? "effects" : "voice";
    const snapshot = { ...options };
    const id = jobs.begin({
      category: "audio",
      action,
      source: "generation",
      label: sound ? "Generating sound effects" : "Generating voice",
      sourceLabel: snapshot.prompt.slice(0, 80),
    });
    if (!id) {
      guard.current = false;
      return;
    }
    try {
      const output = await invoke<GenerationResult>("run_audio_generation", {
        options: snapshot,
        jobId: id,
      });
      setResults((old) => ({ ...old, [key]: output }));
      if (activeAction.current === action) {
        setReview(true);
        setEnabledTakes([output.outputs[0].path]);
        setTake(0);
      }
      appendLog(`Audio complete: ${output.projectPath}`);
      void library.refresh();
      if (activeAction.current === action)
        await loadPreview(output.outputs[0].path);
    } catch (e) {
      const message = String(e);
      if (/cancelled/i.test(message)) {
        if (activeAction.current === action) setCancelled(true);
        appendLog("Audio job cancelled.");
      } else {
        if (activeAction.current === action) setError(message);
        appendLog(`Audio failed: ${message}`);
      }
    } finally {
      jobs.finish(id);
      guard.current = false;
    }
  }
  async function selectTake(index: number) {
    if (!result?.outputs[index]) return;
    setTake(index);
    await loadPreview(result.outputs[index].path);
  }
  async function openProject(pathOverride?: string, takeIndex = 0) {
    try {
      const path = pathOverride ?? await open({
        multiple: false,
        filters: [{ name: "Generated audio project", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      const output = await invoke<GenerationResult>(
        "open_audio_generation_project",
        { path },
      );
      const effects = output.options.model === "stable_audio";
      if (effects !== sound)
        throw new Error(
          `Open this project from ${effects ? "Sound effects" : "Generate voice"} in the Audio menu.`,
        );
      (effects ? setEffects : setVoice)(output.options);
      if (!effects)
        setVoiceMode(
          output.options.model.includes("clone")
            ? "clone"
            : output.options.model === "qwen_design"
              ? "design"
              : "preset",
        );
      setResults((old) => ({
        ...old,
        [effects ? "effects" : "voice"]: output,
      }));
      const selected = Math.min(takeIndex, output.outputs.length - 1);
      setEnabledTakes([output.outputs[selected].path]);
      setTake(selected);
      setReview(true);
      setError("");
      await loadPreview(output.outputs[selected].path);
      void library.refresh();
    } catch (e) {
      setError(String(e));
    }
  }
  async function saveProject() {
    if (!result || !enabledTakes.length) return;
    try {
      const directory = await open({
        directory: true,
        multiple: false,
        title: "Save audio project in folder",
      });
      if (typeof directory !== "string") return;
      const output = await invoke<GenerationResult>(
        "save_audio_generation_project",
        { path: result.projectPath, directory, takes: result.outputs.flatMap((t, i) => enabledTakes.includes(t.path) ? [i] : []) },
      );
      setResults((old) => ({ ...old, [sound ? "effects" : "voice"]: output }));
      setTake(0); setEnabledTakes(output.outputs.map(t => t.path));
      void library.refresh();
      appendLog(`Saved audio project: ${output.projectPath}`);
    } catch (e) {
      setError(String(e));
    }
  }
  async function reuseForCloning() {
    if (!result) return;
    setReuseError("");
    try {
      const output = result.outputs[take] ?? result.outputs[0];
      const source = await invoke<{ duration: number }>("inspect_audio_source", { path: output.path });
      if (source.duration < 0.5 || source.duration > 30) throw new Error("Generate a voice sample between 0.5 and 30 seconds to reuse for cloning.");
      const preferred = await invoke<Status>("audio_generation_status", { model: "qwen_clone_17" });
      const model: GenerationModel = preferred.installed ? "qwen_clone_17" : "qwen_clone_06";
      setVoice(old => ({ ...old, model, prompt: "", instruction: "", language: result.options.language,
        referencePath: output.path, referenceText: result.options.prompt,
        outputName: `${fileName(output.path).replace(/\.wav$/i, "")}_clone.wav` }));
      setVoiceMode("clone"); setReview(false); setError(""); await refresh(model);
    } catch (e) { setReuseError(String(e)); }
  }
  async function useSavedVoice(saved: SavedVoice) {
    setReuseError("");
    try {
      const preferred = await invoke<Status>("audio_generation_status", { model: "qwen_clone_17" });
      mode("clone");
      const model: GenerationModel = preferred.installed ? "qwen_clone_17" : "qwen_clone_06";
      setVoice(old => ({ ...old, model, referencePath: saved.path, referenceText: saved.transcript, language: saved.language }));
      setSelectedVoice(saved.id); setReview(false); await refresh(model);
    } catch (e) { setReuseError(String(e)); }
  }
  async function saveVoice(name: string, transcript: string) {
    const designed = review && result?.options.model === "qwen_design";
    const path = designed ? (result.outputs[take] ?? result.outputs[0]).path : options.referencePath;
    if (!path) throw new Error("Choose a voice reference first.");
    const saved = await invoke<SavedVoice>("save_audio_voice", { path, name, transcript,
      kind: designed ? "created" : "cloned", language: designed ? result.options.language : options.language });
    await library.refreshVoices();
    if (!designed) { setSelectedVoice(saved.id); setVoice(old => ({ ...old, referencePath: saved.path, referenceText: saved.transcript, language: saved.language })); }
    appendLog(`Saved voice: ${saved.name}`);
  }
  async function previewVoice(speaker: string) {
    let presetModel: GenerationModel = voice.model === "qwen_17" ? "qwen_17" : "qwen_06";
    if (!["qwen_06", "qwen_17"].includes(voice.model)) {
      const small = await invoke<Status>("audio_generation_status", { model: "qwen_06" });
      presetModel = small.installed ? "qwen_06" : "qwen_17";
    }
    const id = jobs.begin({
      category: "audio",
      action: "voice_sample",
      source: speaker,
      label: "Previewing voice",
      sourceLabel: speaker,
    });
    if (!id) throw new Error("This voice preview is already loading.");
    try {
      return await invoke<string>("preview_audio_voice", {
        model: presetModel,
        speaker,
        jobId: id,
      });
    } finally {
      jobs.finish(id);
    }
  }
  return {
    previewVoice,
    enabledTakes, setEnabledTakes, library, selectedVoice, useSavedVoice, saveVoice,
    reuseForCloning,
    reuseError,
    options,
    update,
    voiceMode,
    mode,
    result,
    review,
    setReview,
    take,
    selectTake,
    error,
    cancelled,
    running,
    generating,
    statuses,
    setupErrors,
    refresh,
    manage,
    busy,
    setupStep,
    chooseReference,
    run,
    openProject,
    saveProject,
    cancel: () => {
      if (running) void jobs.cancel(running.id);
    },
    cancelSetup: () => {
      if (setupJob) void invoke("cancel_job", { jobId: setupJob });
    },
    referenceName: fileName(options.referencePath),
  };
}
export type AudioGeneration = ReturnType<typeof useAudioGeneration>;
