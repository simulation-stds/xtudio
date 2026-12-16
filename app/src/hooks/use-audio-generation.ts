import type { AppendLog } from "@/lib/job-log";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { useAudioLibrary, type SavedVoice } from "@/hooks/use-audio-library";
import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { fileName } from "@/lib/media-utils";

export async function previewPresetVoice(jobs: JobTracker, presetModel: "qwen_06" | "qwen_17", speaker: string, targetLanguage?: string) {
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
      targetLanguage,
      jobId: id,
    });
  } finally {
    jobs.finish(id);
  }
}

export const generationModels = {
  qwen_06: "0.6B CustomVoice · Preset voices",
  qwen_clone_06: "0.6B Base · Voice cloning",
  qwen_17: "1.7B CustomVoice · Preset voices and instructions",
  qwen_clone_17: "1.7B Base · Voice cloning",
  qwen_design: "1.7B VoiceDesign · Voice description",
  stable_audio: "Stable Audio Open Small",
  sensevoice: "SenseVoice",
  phoneme_aligner: "Phoneme alignment",
  translation_qwen_4b: "Qwen 4B · Local translation",
  omnivoice_q8: "OmniVoice Q8",
  dub_hybrid: "MOSS / CosyVoice",
} as const;
export const generationVariantTitles = {
  qwen_06: "Qwen3-TTS · 0.6B CustomVoice",
  qwen_17: "Qwen3-TTS · 1.7B CustomVoice",
  qwen_clone_06: "Qwen3-TTS · 0.6B Base",
  qwen_clone_17: "Qwen3-TTS · 1.7B Base",
  qwen_design: "Qwen3-TTS · 1.7B VoiceDesign",
  stable_audio: "Stable Audio Open Small",
  sensevoice: "SenseVoice",
  phoneme_aligner: "Phoneme alignment",
  translation_qwen_4b: "Qwen 4B · Local translation",
  omnivoice_q8: "OmniVoice Q8",
  dub_hybrid: "MOSS / CosyVoice",
} as const;
export type GenerationModel = keyof typeof generationModels;
export type VoiceMode = "preset" | "clone" | "design" | "voice_to_voice";
type TimedWord = { word: string; start: number; end: number };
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
  voiceMode?: string;
  sourceAudioPath?: string;
  originalSourcePath?: string;
  timingSummary?: {sourceDuration:number; duration:number; maxStartShift:number; method?: "phoneme" | "phrase_fallback"} | null;
  sourceDuration?: number;
  sourceWords?: TimedWord[];
  deliveryAnalysis?: {start:number; end:number; emotion:string | null; event:string | null; rms:number}[];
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
  appendLog: AppendLog;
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
  const [referencePreview, setReferencePreview] = useState<{source:string; audio:string} | null>(null);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("preset");
  const [transcribingSource, setTranscribingSource] = useState(false);
  const [sourceSelection, setSourceSelection] = useState("");
  const [transcriptApproved, setTranscriptApproved] = useState(false);
  const [whisperMissing, setWhisperMissing] = useState(false);
  const [missingPrepModel, setMissingPrepModel] = useState<"bandit" | "deepfilter" | null>(null);
  const [sourceStep, setSourceStep] = useState("");
  const sourceJob = useRef<string | null>(null);
  const sourceCancel = useRef(false);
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
      (isAudioGeneration(job.action) || job.action === "voice_sample" || job.action === "translate_audio"),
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
  const refreshPrep = useCallback(async () => {
    const [bandit, deep] = await Promise.all([invoke<Status>("audio_model_status", {model:"bandit"}), invoke<Status>("audio_model_status", {model:"deepfilter"})]);
    setMissingPrepModel(!bandit.installed ? "bandit" : !deep.installed ? "deepfilter" : null);
  }, []);
  useEffect(() => {
    if (voiceMode === "voice_to_voice") void refreshPrep().catch(() => {});
  }, [voiceMode, refreshPrep]);
  useEffect(() => {
    if (voiceMode === "voice_to_voice") { void refresh("sensevoice"); void refresh("phoneme_aligner"); }
  }, [voiceMode, refresh]);
  useEffect(() => {
    if (!busy) return;
    const unlisten = listen<{ stage: string; message: string }>(
      "upscale-progress",
      ({ payload }) => {
        if (
          payload.stage ===
          (busy === "stable_audio" ? "Stable Audio Open Small" : busy === "sensevoice" ? "SenseVoice" : busy === "phoneme_aligner" ? "Phoneme alignment" : (busy === "translation_qwen_4b" || busy === "omnivoice_q8" || busy === "dub_hybrid") ? generationVariantTitles[busy] : "Qwen3-TTS")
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
      voiceMode: value,
      model:
        value === "voice_to_voice" ? "qwen_17" : value === "clone"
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
      if (!uninstall && model !== "stable_audio" && model !== "sensevoice" && model !== "phoneme_aligner" && model !== "translation_qwen_4b" && model !== "omnivoice_q8" && model !== "dub_hybrid") {
        setVoice((old) => ({
          ...old,
          model,
          instruction: model === "qwen_06" ? "" : old.instruction,
        }));
        setVoiceMode(previous => previous === "voice_to_voice" ? previous : model.includes("clone") ? "clone" : model === "qwen_design" ? "design" : "preset");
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
            name: "Reference audio or video",
            extensions: ["wav", "mp3", "flac", "m4a", "ogg", "opus", "mp4", "mov", "mkv", "webm"],
          },
        ],
      });
      if (typeof path === "string") {
        const audio = /\.(mp4|mov|mkv|webm)$/i.test(path)
          ? await invoke<string>("prepare_video_audio", { path, preserveChannels: true, purpose: "reference" })
          : path;
        setReferencePreview({source: path, audio});
        setSelectedVoice(""); setError(""); update({ referencePath: path });
      }
    } catch (e) {
      setError(String(e));
    }
  }
  async function chooseSource() {
    if (guard.current) return;
    try {
      const chosen = await open({ multiple: false, filters: [{ name: "Audio or video", extensions: ["wav", "mp3", "flac", "m4a", "ogg", "opus", "mp4", "mov", "mkv", "webm"] }] });
      if (typeof chosen !== "string") return;
      setSourceSelection(chosen); setTranscriptApproved(false); setError(""); setReview(false);
      setVoice(old => ({ ...old, prompt: "", sourceAudioPath: "", originalSourcePath: "", sourceWords: [], deliveryAnalysis: [] }));
    } catch (e) { setError(String(e)); }
  }
  async function processSource() {
    if (guard.current || !sourceSelection) return;
    const chosen = sourceSelection;
    try {
      setError(""); setTranscriptApproved(false);
      setVoice(old => ({ ...old, prompt: "", sourceAudioPath: "", originalSourcePath: "", sourceWords: [], deliveryAnalysis: [] }));
      const sense = await invoke<Status>("audio_generation_status", {model:"sensevoice"});
      setStatuses(previous => ({ ...previous, sensevoice: sense }));
      if (!sense.installed) return;
      const status = await invoke<Status>("transcription_status", { device: "cpu" });
      setWhisperMissing(!status.installed);
      if (!status.installed) return;
      const [bandit, deep] = await Promise.all([invoke<Status>("audio_model_status", {model:"bandit"}), invoke<Status>("audio_model_status", {model:"deepfilter"})]);
      const missing = !bandit.installed ? "bandit" : !deep.installed ? "deepfilter" : null;
      setMissingPrepModel(missing); if (missing) return;
      guard.current = true; sourceCancel.current = false; setTranscribingSource(true);
      const id = jobs.begin({ category: "audio", action: "voice_to_voice_transcribe", source:chosen, label: "Preparing source", sourceLabel: fileName(chosen) });
      if (!id) throw new Error("This source is already being processed.");
      sourceJob.current = id; setSourceStep("Separating and cleaning dialogue…");
      const prepared = await invoke<{originalPath:string; cleanedPath:string; duration:number}>("prepare_voice_to_voice_source", {path:chosen, jobId:id});
      if (sourceCancel.current) { setCancelled(true); return; }
      const source = prepared.cleanedPath;
      setSourceStep("Transcribing cleaned dialogue…");
      const project = await invoke<{ language: string; cues: { words?: {word:string; start?:number; end?:number}[] }[]; warnings?: string[] }>("run_transcription", { jobId: id, options: { source, start: 0, end: prepared.duration, model: "small", device: "cpu", language: "auto", saveProject: false } });
      if (sourceCancel.current) { setCancelled(true); return; }
      const rawWords = project.cues.flatMap(cue => cue.words ?? []);
      const words = rawWords.filter((w): w is TimedWord => typeof w.word === "string" && typeof w.start === "number" && typeof w.end === "number");
      if (words.length !== rawWords.length || !words.length) throw new Error("Word timing is unavailable. Check WhisperX alignment setup and retry.");
      if (words.map(w => w.word.trim()).join(" ").length > 4000) throw new Error("The transcript is too long. Choose a shorter source clip (up to 4,000 characters).");
      const languages: Record<string, string> = { en: "English", zh: "Chinese", ja: "Japanese", ko: "Korean", de: "German", fr: "French", ru: "Russian", pt: "Portuguese", es: "Spanish", it: "Italian" };
      setSourceStep("Analyzing source delivery…");
      const analysis = await invoke<NonNullable<GenerationOptions["deliveryAnalysis"]>>("analyze_voice_delivery", {source, duration:prepared.duration, words, jobId:id});
      if (sourceCancel.current) { setCancelled(true); return; }
      if (!analysis.length) throw new Error("Delivery analysis returned no speech segments. Try a different source.");
      setVoice(old => ({ ...old, voiceMode: "voice_to_voice", sourceAudioPath: source, originalSourcePath: prepared.originalPath, sourceDuration: prepared.duration, sourceWords: words, deliveryAnalysis: analysis, prompt: words.map(w => w.word.trim()).join(" "), language: languages[project.language] ?? "Auto" }));
      setReview(false);
      if (project.warnings?.length) appendLog(`Voice transcription: ${project.warnings.join(" ")}`);
    } catch (e) {
      const message = String(e);
      const logContext = { source: "Source audio", operationId: sourceJob.current };
      if (/cancelled/i.test(message)) {
        setCancelled(true);
        appendLog("Source processing cancelled", { ...logContext, kind: "cancelled" });
      } else {
        setError(message);
        appendLog(message, { ...logContext, kind: "error" });
      }
    }
    finally { if (sourceJob.current) { jobs.finish(sourceJob.current); sourceJob.current = null; } guard.current = false; setTranscribingSource(false); }
  }
  async function cancelSource() { sourceCancel.current = true; if (sourceJob.current) await jobs.cancel(sourceJob.current); }
  async function run() {
    if (guard.current || generating) return;
    guard.current = true;
    setReuseError("");
    setError("");
    setCancelled(false);
    const key = sound ? "effects" : "voice";
    const snapshot = { ...options, voiceMode: sound ? "" : voiceMode };
    if (voiceMode === "voice_to_voice" && !sound) {
      if (!transcriptApproved) { setError("Review and approve the transcript before changing the voice."); guard.current = false; return; }
      const original = snapshot.sourceWords ?? [];
      const edited = snapshot.prompt.trim().split(/\s+/);
      if (!snapshot.sourceAudioPath || !original.length || edited.length !== original.length) {
        setError("Choose a source and keep the transcript word count unchanged so timing can be preserved."); guard.current = false; return;
      }
      snapshot.sourceWords = original.map((word, i) => ({ ...word, word: edited[i] }));
    }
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
    const logContext = { operationId: id, source: sound ? "Sound effects" : "Voice generation" };
    appendLog(sound ? "Generating sound effects" : "Generating speech", { ...logContext, kind: "run" });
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
      appendLog(output.outputs.map(take => `${fileName(take.path)}\n${take.path}`).join("\n"), { ...logContext, kind: "saved", notify: "success" });
      void library.refresh();
      if (activeAction.current === action)
        await loadPreview(output.outputs[0].path);
    } catch (e) {
      const message = String(e);
      if (/cancelled/i.test(message)) {
        if (activeAction.current === action) setCancelled(true);
        appendLog("Audio job cancelled", { ...logContext, kind: "cancelled" });
      } else {
        if (activeAction.current === action) setError(message);
        appendLog(message, { ...logContext, kind: "error", notify: "failure" });
      }
    } finally {
      jobs.finish(id);
      guard.current = false;
    }
  }
  function newTask() {
    if (guard.current || generating || transcribingSource) return;
    if (sound) setEffects(initial(true));
    else {
      const model: GenerationModel = voiceMode === "voice_to_voice" ? "qwen_17" : voiceMode === "clone" ? "qwen_clone_06" : voiceMode === "design" ? "qwen_design" : "qwen_06";
      setVoice({ ...initial(), voiceMode, model });
      setSelectedVoice("");
      setReferencePreview(null);
      setSourceSelection("");
      setTranscriptApproved(false);
      setWhisperMissing(false);
      setSourceStep("");
    }
    setResults(previous => {
      const next = { ...previous };
      delete next[sound ? "effects" : "voice"];
      return next;
    });
    setReview(false); setTake(0); setEnabledTakes([]);
    setError(""); setCancelled(false); setReuseError("");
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
      if (!effects && output.options.voiceMode === "voice_to_voice") { setSourceSelection(output.options.originalSourcePath || output.options.sourceAudioPath || ""); setTranscriptApproved(false); }
      if (!effects)
        setVoiceMode(
          output.options.voiceMode === "voice_to_voice" ? "voice_to_voice" : output.options.model.includes("clone")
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
      if (voiceMode !== "voice_to_voice") mode("clone");
      const model: GenerationModel = preferred.installed ? "qwen_clone_17" : "qwen_clone_06";
      setVoice(old => ({ ...old, model, referencePath: saved.path, referenceText: saved.transcript, language: voiceMode === "voice_to_voice" ? old.language : saved.language }));
      setSelectedVoice(saved.id); setReview(false); await refresh(model);
    } catch (e) { setReuseError(String(e)); }
  }
  function usePresetVoice(speaker: string) {
    setSelectedVoice("");
    if (voiceMode === "voice_to_voice") setVoice(old => ({ ...old, model: "qwen_17", speaker, referencePath: "", referenceText: "" }));
    else { mode("preset"); setVoice(old => ({ ...old, model: statuses.qwen_06?.installed ? "qwen_06" : statuses.qwen_17?.installed ? "qwen_17" : "qwen_06", speaker })); }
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
    return previewPresetVoice(jobs, presetModel, speaker);
  }
  return {
    previewVoice, chooseSource, processSource, sourceSelection, transcriptApproved, setTranscriptApproved, cancelSource, transcribingSource, whisperMissing, missingPrepModel, sourceStep, refreshPrep, usePresetVoice,
    referencePreviewPath: referencePreview?.source === options.referencePath ? referencePreview.audio : options.referencePath,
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
    newTask,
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
