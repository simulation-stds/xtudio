import { useCallback, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useDubHistory, type DubDraft, type DubReviewTab } from "@/hooks/use-dub-history";
import { previewPresetVoice } from "@/hooks/use-audio-generation";
import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { fileName, localAssetSrc } from "@/lib/media-utils";
import { dubEngineRuntime, inspectDubSetup, type DubSetupPlan } from "@/lib/dub-setup";
import type { TranscriptCorrection } from "@/lib/dub-find-rules";
import { isWhisperxDeviceFailure, recordWhisperxTime, whisperxChoices, whisperxTimingKey, type WhisperxChoice, type WhisperxGpu,
  type WhisperxTimings,
  type WhisperxPreference, type WhisperxStage, type WhisperxStatus } from "@/lib/whisperx-processing";

export const dubPresets = ["Ryan", "Vivian", "Aiden", "Serena", "Dylan", "Sohee", "Eric", "Ono_Anna", "Uncle_Fu"];
const dubLanguageNames = { es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese" } as const;
export type DubLanguage = keyof typeof dubLanguageNames;
export const dubLanguages = Object.entries(dubLanguageNames).map(([value, label]) => ({ value, label }));
export function dubLanguageName(language: DubLanguage = "es") { return dubLanguageNames[language]; }
export const MAX_DUB_SPEAKERS = 16;
export const dubEngines = [
  { value: "omni_voice", label: "OmniVoice Q8" },
  { value: "moss_cosy_voice", label: "MOSS / CosyVoice" },
  { value: "qwen", label: "Qwen3-TTS" },
];
export type Engine = "qwen" | keyof typeof dubEngineRuntime;
export type DubCue = { id: string; start: number; end: number; speaker: string; source: string; translation: string; speech?: string; take?: number };
export type DubName = { manual?: boolean; word: string; sourceWord: string; cueId: string; readings: string[]; customReadings?: string[]; selected: string | null };
export function customPronunciations(name: DubName) {
  const values = name.customReadings ?? [];
  const selected = name.selected;
  if (selected && selected !== name.word && !name.readings.includes(selected) && !values.includes(selected)) {
    // Older drafts stored the custom spelling only as the active choice.
    return [...values, selected];
  }
  return values;
}

export type TranslationProvider = "local" | "deepseek";
type Retranslation = { translations: string[]; names: DubName[] };

export function unexpectedScriptMatches(source: string, translation: string) {
  // All supported dub languages use Latin letters. Preserve names quoted verbatim from the source.
  const matches = [...translation.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]+/gu)]
    .filter(match => !source.includes(match[0]));
  return matches.reduce((length, match) => length + match[0].length, 0) >= 4 ? matches : [];
}

type Voice = { model: string; preset: string };
type DubOptions = { sourcePath: string; duration: number; outputName: string; cues: DubCue[]; voices: Record<string, Voice>; engine: Engine; pronunciations: DubName[]; targetLanguage: DubLanguage };
type DubResult = { projectPath: string; outputPath: string; options: DubOptions; timing: { duration: number; cues: { id: string; start: number; end: number; overrun: number; sourceOverlap?: number }[] } };
type Prepared = { originalPath: string; cleanedPath: string; duration: number; separationDevice?: string };
type Transcript = { language: string; cues: { start: number; end: number; text: string; speaker?: string }[]; warnings?: string[] };
type Notice = { severity: "failure" | "setup" | "cancelled" | "success"; title: string; message: string; model?: string; retry?: () => void; continueWithOneVoice?: () => void };
type Status = { installed: boolean };

const sourceExtensions = ["wav", "mp3", "flac", "m4a", "aac", "ogg", "opus", "mp4", "mov", "mkv", "webm", "avi"];
function sourceName(path: string) { return fileName(path).replace(/\.[^.]+$/, ""); }
function lastDiagnostic(error: unknown) {
  const lines = String(error).trim().split("\n");
  return lines[lines.length - 1];
}
function pattern(word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu");
}
export function pronunciationPattern(words: string[]) {
  const alternatives = words.filter(Boolean).sort((a, b) => b.length - a.length)
    .map(word => pattern(word).source);
  return alternatives.length ? new RegExp(alternatives.join("|"), "giu") : undefined;
}
export function mentionCount(word: string, cues: DubCue[]) {
  return cues.reduce((count, cue) => count + (cue.translation.match(pattern(word))?.length ?? 0), 0);
}
export function pronunciationCue(name: DubName, cues: DubCue[]) {
  return cues.find(cue => cue.id === name.cueId && mentionCount(name.word, [cue])) ??
    cues.find(cue => mentionCount(name.word, [cue]));
}
export function spokenCue(cue: DubCue, names: DubName[]) {
  const terms = names.filter(name => name.selected && name.word);
  const match = pronunciationPattern(terms.map(term => term.word));
  if (!match) return cue.translation;
  const replacements = new Map(terms.map(term => [term.word.toLowerCase(), term.selected!]));
  return cue.translation.replace(match, part => replacements.get(part.toLowerCase()) ?? part);
}
function defaultVoice(index: number) { return dubPresets[index % dubPresets.length]; }
function voicesFor(cues: DubCue[], selected: Record<string, string>) {
  const speakers = [...new Set(cues.map(cue => cue.speaker).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return Object.fromEntries(speakers.map((speaker, index) => {
    const number = Number(/^speaker-(\d+)$/.exec(speaker)?.[1]);
    const voiceIndex = Number.isSafeInteger(number) && number > 0 ? number - 1 : index;
    return [speaker, { model: "qwen_06", preset: selected[speaker] || defaultVoice(voiceIndex) }];
  }));
}
export function subtitleTime(seconds: number, separator = ".") {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
}
function subtitleText(result: DubResult) {
  const times = new Map(result.timing.cues.map(cue => [cue.id, cue]));
  return result.options.cues.map((cue, i) => {
    const time = times.get(cue.id) ?? cue;
    return `${i + 1}\n${subtitleTime(time.start, ",")} --> ${subtitleTime(time.end, ",")}\n${cue.translation}\n`;
  }).join("\n");
}

function useOperation(jobs: JobTracker, activeJobs: RunningJob[]) {
  const current = useRef("");
  const cancelled = useRef(false);
  const [id, setId] = useState("");
  const [step, setStep] = useState("");
  return {
    active: activeJobs.find(job => job.id === id),
    running: Boolean(id),
    step,
    blocked: () => Boolean(current.current),
    start(source: string, label: string) {
      if (current.current) return null;
      const next = jobs.begin({ category: "audio", action: "translate_audio", source, sourceLabel: fileName(source), label });
      if (!next) return null;
      current.current = next;
      cancelled.current = false;
      setId(next);
      setStep(label);
      return next;
    },
    finish(jobId: string) { jobs.finish(jobId); current.current = ""; setId(""); },
    report(message: string) {
      setStep(message);
      if (current.current) jobs.update(current.current, null, message);
    },
    check() { if (cancelled.current) throw new Error("Audio job cancelled."); },
    cancel() { cancelled.current = true; if (current.current) void jobs.cancel(current.current); },
  };
}

class CpuDubbingSetupError extends Error {}

const whisperxTimingStore = "xtudio.translate.whisperxDurations.v1";

function loadWhisperxTimings(): WhisperxTimings {
  try {
    const stored = JSON.parse(localStorage.getItem(whisperxTimingStore) ?? "{}");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch { return {}; }
}

export function useAudioTranslation(jobs: JobTracker, activeJobs: RunningJob[], appendLog: (message: string) => void, devicePreference: WhisperxPreference, automaticDevices = true) {
  const work = useOperation(jobs, activeJobs);
  const timings = useRef<WhisperxTimings | undefined>(undefined);
  const setupLock = useRef(false);
  const setupCheck = useRef(0);
  const [setupStep, setSetupStep] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupPlan, setSetupPlan] = useState<DubSetupPlan>();
  const [forceCpuSetup, setForceCpuSetup] = useState(false);
  const [detectSpeakers, setDetectSpeakers] = useState(true);
  const [source, setSource] = useState("");
  const [prepared, setPrepared] = useState<Prepared>();
  const [cues, setCues] = useState<DubCue[]>([]);
  const [names, setNames] = useState<DubName[]>([]);
  const [voiceSelection, setVoiceSelection] = useState<Record<string, string>>({});
  const [targetLanguage, setTargetLanguage] = useState<DubLanguage>("es");
  const [translatedLanguage, setTranslatedLanguage] = useState<DubLanguage>("es");
  const [engine, setEngine] = useState<Engine>("omni_voice");
  const [outputName, setOutputName] = useState("translated_audio.wav");
  const [tab, setTab] = useState<DubReviewTab>("voices");
  const [voicesConfirmed, setVoicesConfirmed] = useState(false);
  const [draftId, setDraftId] = useState("");
  const previousProject = useRef<string | undefined>(undefined);
  const [approved, setApproved] = useState(false);
  // Older drafts can report pending edits without identifying their cues.
  const [dirtyNameCues, setDirtyNameCues] = useState<string[] | null>([]);
  const [result, setResult] = useState<DubResult>();
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [warning, setWarning] = useState("");
  const [sourceDevices, setSourceDevices] = useState<Partial<Record<WhisperxStage | "separation" | "translation", string>>>({});
  // Original excerpts share the native temporary-file queue, so keep the WAV bytes for replay.
  const previews = useRef(new Map<string, { path: string; bytes: ArrayBuffer }>());
  const [preparingPronunciations, setPreparingPronunciations] = useState(false);
  const replayId = useRef(0);
  const [audition, setAudition] = useState<{ key: string; path: string; bytes: ArrayBuffer; id: number }>();
  const [notification, setNotification] = useState<{ id: number; kind: "success" | "failure" }>();
  const notificationId = useRef(0);

  const voices = useMemo(() => voicesFor(cues, voiceSelection), [cues, voiceSelection]);
  const needsTranslation = cues.length > 0 && targetLanguage !== translatedLanguage;
  const transcriptReady = cues.length > 0 && !needsTranslation && cues.every(cue => cue.speaker && cue.translation.trim());
  const ready = transcriptReady && voicesConfirmed && approved && names.every(name => name.selected !== null);
  const draft = useMemo<DubDraft | undefined>(() => draftId && source ? {
    source, preparedPath: prepared?.originalPath, duration: prepared?.duration, outputName, engine, targetLanguage,
    translatedLanguage, cues, names, voices: Object.fromEntries(Object.entries(voices).map(([id, voice]) => [id, voice.preset])),
    voicesConfirmed, approved, namesDirty: dirtyNameCues === null || dirtyNameCues.length > 0,
    dirtyNameCues: dirtyNameCues ?? undefined, tab, warning, previousProject: result?.projectPath ?? previousProject.current,
  } : undefined, [draftId, source, prepared, outputName, engine, targetLanguage, translatedLanguage, cues, names, voices,
    voicesConfirmed, approved, dirtyNameCues, tab, warning, result]);
  const history = useDubHistory(draftId, draft);
  function ensureDraft() {
    if (source && !draftId) setDraftId(crypto.randomUUID());
  }
  const resultIsCurrent = useMemo(() => {
    const saved = result?.options;
    if (!saved || (saved.targetLanguage ?? "es") !== targetLanguage ||
        saved.engine !== engine || saved.cues.length !== cues.length) return false;
    if (Object.entries(voices).some(([speaker, voice]) =>
      saved.voices[speaker]?.preset !== voice.preset || saved.voices[speaker]?.model !== voice.model
    )) return false;
    return cues.every((cue, index) => {
      const previous = saved.cues[index];
      return cue.id === previous.id && cue.speaker === previous.speaker &&
        cue.start === previous.start && cue.end === previous.end && (cue.take ?? 0) === (previous.take ?? 0) &&
        cue.source === previous.source && cue.translation === previous.translation &&
        spokenCue(cue, names) === (previous.speech ?? spokenCue(previous, saved.pronunciations ?? []));
    });
  }, [cues, engine, names, result, targetLanguage, voices]);
  const settingsReady = async (command: string, args: Record<string, unknown>, model: string) => {
    const status = await invoke<Status>(command, args);
    if (!status.installed) {
      setNotice({ severity: "setup", title: `${model} setup required`, message: `Install or repair ${model} in Settings → Tool catalog → Audio.`, model });
      return null;
    }
    return status;
  };
  function fail(error: unknown, title: string, retry?: () => void) {
    const message = String(error);
    if (/cancelled/i.test(message)) {
      setNotice({ severity: "cancelled", title: "Job cancelled", message: "Your source and review are ready to use again." });
    } else {
      appendLog(`Translate audio: ${message}`);
      setNotice({ severity: "failure", title, message: message.split("\n")[0], retry });
      setNotification({ id: ++notificationId.current, kind: "failure" });
    }
  }
  function reset() {
    if (work.blocked() || setupLock.current) return;
    setForceCpuSetup(false);
    previews.current.clear();
    setSource(""); setPrepared(undefined); setCues([]); setNames([]);
    setVoiceSelection({}); setOutputName("translated_audio.wav");
    setApproved(false); setDirtyNameCues([]); setTab("voices"); setResult(undefined);
    setDraftId(""); setVoicesConfirmed(false); previousProject.current = undefined;
    setReview(false); setNotice(undefined); setWarning(""); setAudition(undefined); setSourceDevices({});
  }
  function select(path: string) {
    if (work.blocked() || setupLock.current) return;
    reset();
    setSource(path);
    setDraftId(crypto.randomUUID());
    setOutputName(`${sourceName(path)}_${targetLanguage}.wav`);
  }
  async function choose() {
    try {
      const path = await open({ multiple: false, filters: [{ name: "Audio or video", extensions: sourceExtensions }] });
      if (typeof path === "string") select(path);
    } catch (e) { fail(e, "Could not open source"); }
  }
  async function openProject() {
    if (work.blocked() || setupLock.current) return;
    try {
      const path = await open({ multiple: false, filters: [{ name: "Audio translation project", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      await openResult(path);
    } catch (e) { fail(e, "Could not open project"); }
  }

  async function openResult(path: string) {
    if (work.blocked() || setupLock.current) return;
    try {
      await history.flush();
      const saved = await invoke<DubResult>("open_audio_translation_project", { path });
      reset();
      const options = saved.options;
      setSource(options.sourcePath);
      setPrepared({ originalPath: options.sourcePath, cleanedPath: options.sourcePath, duration: options.duration });
      setCues(options.cues);
      setNames(options.pronunciations ?? []);
      setVoiceSelection(Object.fromEntries(Object.entries(options.voices).map(([id, voice]) => [id, voice.preset])));
      setOutputName(options.outputName);
      setEngine(options.engine);
      setTargetLanguage(options.targetLanguage ?? "es");
      setTranslatedLanguage(options.targetLanguage ?? "es");
      setVoicesConfirmed(true); setApproved(true);
      setTab("transcript"); setResult(saved); setReview(true);
      void history.refresh();
    } catch (e) { fail(e, "Could not open project"); }
  }

  async function resumeDraft(id: string) {
    if (work.blocked() || setupLock.current) return;
    try {
      await history.flush();
      const saved = await invoke<DubDraft>("open_dub_draft", { id });
      reset();
      setSource(saved.source); setOutputName(saved.outputName); setEngine(saved.engine);
      setTargetLanguage(saved.targetLanguage); setTranslatedLanguage(saved.translatedLanguage);
      setCues(saved.cues); setNames(saved.names); setVoiceSelection(saved.voices);
      setVoicesConfirmed(saved.voicesConfirmed); setApproved(saved.approved);
      setDirtyNameCues(saved.dirtyNameCues ?? (saved.namesDirty ? null : []));
      setTab(saved.voicesConfirmed ? saved.tab : "voices"); setWarning(saved.warning);
      previousProject.current = saved.previousProject ?? undefined;
      currentDraft.current = id;
      setDraftId(id);
      if (saved.preparedPath && saved.duration) {
        setPrepared({ originalPath: saved.preparedPath, cleanedPath: saved.preparedPath, duration: saved.duration });
      }
    } catch (e) { fail(e, "Could not resume draft"); }
  }

  async function archiveDraft(id: string) {
    if (work.blocked() || setupLock.current) return;
    if (await history.changeStatus(id, "archived") && id === currentDraft.current) reset();
  }

  const currentDraft = useRef(draftId);
  currentDraft.current = draftId;

  function confirmVoices() {
    if (!Object.keys(voices).length || work.blocked() || needsTranslation) return;
    ensureDraft();
    setVoicesConfirmed(true);
    setTab("transcript");
  }

  function changeEngine(next: Engine) {
    if (engine === next || work.blocked()) return;
    ensureDraft();
    setEngine(next);
    setAudition(undefined);
  }
  function changeOutputName(next: string) {
    if (!review) ensureDraft();
    setOutputName(next);
  }
  function changeTargetLanguage(language: DubLanguage) {
    if (work.blocked() || language === targetLanguage) return;
    if (source && outputName === `${sourceName(source)}_${targetLanguage}.wav`) {
      setOutputName(`${sourceName(source)}_${language}.wav`);
    }
    ensureDraft();
    setTargetLanguage(language);
    setTab("voices"); setReview(false); setAudition(undefined); setNotice(undefined);
  }
  function selectVoice(speaker: string, preset: string) {
    if (work.blocked()) return;
    if (voices[speaker]?.preset === preset) return;
    ensureDraft();
    setVoiceSelection(previous => ({ ...previous, [speaker]: preset }));
    setVoicesConfirmed(false);
    setAudition(undefined);
  }
  async function originalPreview(cue: Pick<DubCue, "start" | "end">, path = prepared?.originalPath) {
    if (!path) throw new Error("Process the source audio first.");
    return invoke<string>("prepare_dub_original", { path, start: cue.start, end: Math.min(cue.end, cue.start + 15) });
  }
  const preferredSetupDevice = automaticDevices || devicePreference[0] ? "cuda" : "cpu";
  const checkSetup = useCallback(async () => {
    if (setupLock.current) return;
    const check = ++setupCheck.current;
    setSetupPlan(undefined);
    setSetupError("");
    try {
      const plan = await inspectDubSetup(engine, preferredSetupDevice, forceCpuSetup, detectSpeakers);
      if (setupCheck.current === check) setSetupPlan(plan);
    } catch (error) {
      if (setupCheck.current === check) setSetupError(lastDiagnostic(error));
    }
  }, [engine, preferredSetupDevice, forceCpuSetup, detectSpeakers]);

  async function installSetup() {
    if (setupLock.current || work.blocked() || !setupPlan) return;
    setupLock.current = true;
    ++setupCheck.current;
    setSetupStep("Checking installed tools…");
    setSetupError("");
    try {
      const plan = await inspectDubSetup(engine, preferredSetupDevice, forceCpuSetup, detectSpeakers);
      setSetupPlan(plan);
      if (plan.requirements.length || plan.credentialRequired) return;
      if (plan.steps.some(step => !setupPlan.steps.some(planned => planned.label === step.label))) {
        setSetupError("The required tools changed. Review the updated list before installing.");
        return;
      }
      for (const step of plan.steps) {
        setSetupStep(`Setting up ${step.label}…`);
        await invoke(step.command, step.args);
      }
      const result = await inspectDubSetup(engine, preferredSetupDevice, forceCpuSetup, detectSpeakers);
      setSetupPlan(result);
      if (!result.steps.length) {
        setForceCpuSetup(false);
        setNotice(current => current?.retry ? { severity: "setup", title: "Ready to continue", message: "The CPU fallback is ready. Continue with the work already completed.", retry: current.retry } : undefined);
      }
    } catch (error) {
      setSetupError(lastDiagnostic(error));
      try { setSetupPlan(await inspectDubSetup(engine, preferredSetupDevice, forceCpuSetup, detectSpeakers)); } catch {}
    } finally {
      setupLock.current = false;
      setSetupStep("");
    }
  }

  async function runWhisperx<T>(
    stage: WhisperxStage, status: Record<"cpu" | "cuda", WhisperxStatus>, duration: number,
    run: (choice: WhisperxChoice) => Promise<T>,
  ) {
    const gpus = status.cuda.installed && status.cuda.gpuAvailable
      ? await invoke<WhisperxGpu[]>("whisperx_cuda_devices")
      : [];
    const history = timings.current ??= loadWhisperxTimings();
    const choices = whisperxChoices(stage, devicePreference, status, gpus, automaticDevices ? { duration, timings: history } : undefined);
    const task = stage === "transcription" ? "Transcription" : "Speaker detection";
    if (!choices.length) {
      if (!status.cpu.installed || (stage === "speakers" && !status.cpu.speakerModelReady)) {
        throw new CpuDubbingSetupError(`${task} needs more free GPU memory or the CPU fallback setup.`);
      }
      throw new Error(`${task} has no ready processing device. Check WhisperX setup or free GPU memory.`);
    }
    let switchedToCpu = automaticDevices && choices[0].device === "cpu" &&
      status.cuda.installed && (stage === "transcription" || status.cuda.speakerModelReady) &&
      !whisperxChoices(stage, [], status, gpus, { duration, timings: {} }).some(choice => choice.device === "cuda");
    for (const [index, choice] of choices.entries()) {
      work.check();
      const label = switchedToCpu ? "CPU (GPU unavailable)" : choice.label;
      setSourceDevices(previous => ({ ...previous, [stage]: label }));
      work.report(`${task} on ${label}…`);
      appendLog(`Translate audio: ${task} on ${label}.`);
      const started = performance.now();
      try {
        const result = await run(choice);
        work.check();
        timings.current = recordWhisperxTime(timings.current ?? history, whisperxTimingKey(stage, duration, choice.cudaDevice),
          (performance.now() - started) / 1000, duration);
        try { localStorage.setItem(whisperxTimingStore, JSON.stringify(timings.current)); } catch {}
        return result;
      } catch (error) {
        work.check();
        const fallback = choices[index + 1];
        if (!isWhisperxDeviceFailure(error)) throw error;
        if (!fallback) {
          if (choice.device === "cuda" && (!status.cpu.installed || (stage === "speakers" && !status.cpu.speakerModelReady))) {
            throw new CpuDubbingSetupError(`${task} could not finish on the GPU. Set up the CPU fallback to retry this step.`);
          }
          throw error;
        }
        switchedToCpu = choice.device === "cuda" && fallback.device === "cpu";
        appendLog(`Translate audio: ${task} failed on ${choice.label}. Retrying on ${fallback.label}. ${lastDiagnostic(error)}`);
      }
    }
    throw new Error(`${task} did not complete.`);
  }

  async function reviewTranscript(jobId: string, media: Prepared, transcript: Transcript, warnings: string[], allowOneVoice: boolean) {
    const timed = transcript.cues
      .map(cue => ({ ...cue, start: Math.max(0, cue.start), end: Math.min(cue.end, media.duration) }))
      .filter(cue => cue.text.trim() && cue.start < cue.end)
      .sort((a, b) => a.start - b.start);
    if (!timed.length) throw new Error("No timed speech was detected.");
    const hasSpeakerLabels = timed.some(cue => cue.speaker);
    if (!hasSpeakerLabels && !allowOneVoice) {
      setNotice({
        severity: "failure", title: "Speaker detection returned no labels",
        message: "Retry speaker detection or continue with one voice and assign speakers in the transcript.",
        retry: () => void process(false, { media, transcript, warnings }),
        continueWithOneVoice: () => void process(true, { media, transcript, warnings }),
      });
      return;
    }
    if (!hasSpeakerLabels) {
      warnings.push("Continuing with one voice. You can label speakers in the transcript before dubbing.");
    }
    const speakerIds = new Map<string, string>();
    for (const { speaker } of timed) {
      if (speaker && !speakerIds.has(speaker)) speakerIds.set(speaker, `speaker-${speakerIds.size + 1}`);
    }
    if (speakerIds.size > MAX_DUB_SPEAKERS) {
      throw new Error(`This recording has more than ${MAX_DUB_SPEAKERS} detected speakers. Choose a shorter section.`);
    }
    const draft = timed.map((cue, index): DubCue => ({
      id: `cue-${index + 1}`, start: cue.start, end: cue.end,
      speaker: hasSpeakerLabels ? speakerIds.get(cue.speaker ?? "") ?? "" : "speaker-1",
      source: cue.text.trim(), translation: "",
    }));
    await translateDraft(jobId, media, draft, warnings);
  }

  async function translateDraft(jobId: string, media: Prepared, draft: DubCue[], warnings: string[]) {
    work.report(`Translating the transcript into ${dubLanguageName(targetLanguage)}…`);
    const translated = await invoke<string[]>("translate_audio_lines", { jobId, lines: draft.map(cue => ({
      text: cue.source, speaker: cue.speaker || undefined, seconds: Math.max(0.05, cue.end - cue.start),
    })), targetLanguage });
    work.check();
    const reviewed = draft.map((cue, i) => ({ ...cue, translation: translated[i] }));
    work.report("Flagging pronunciations…");
    const flags = await invoke<DubName[]>("review_audio_pronunciations", { jobId, cues: reviewed, targetLanguage });
    work.check();
    setPrepared(media); setCues(reviewed); setNames(flags);
    setTranslatedLanguage(targetLanguage);
    setWarning(warnings.join(" ")); setTab("voices"); setVoicesConfirmed(false); setApproved(false);
    setDirtyNameCues([]); setResult(undefined); setReview(false);
  }

  async function translationProviderReady() {
    const provider = await invoke<{ configured: boolean; credentialError?: string }>("deepseek_key_status");
    const ready = provider.configured ||
      await settingsReady("audio_generation_status", { model: "translation_qwen_4b" }, "Qwen 4B · Local translation");
    return { ready, credentialError: provider.credentialError };
  }

  async function retranslate() {
    if (!needsTranslation || !prepared || !source) return;
    const id = work.start(source, "Translating the transcript");
    if (!id) return;
    setNotice(undefined); setAudition(undefined);
    try {
      if (!(await translationProviderReady()).ready) return;
      work.check();
      const draft = cues.map(cue => ({ ...cue, translation: "", speech: undefined, take: undefined }));
      await translateDraft(id, prepared, draft, warning ? [warning] : []);
    } catch (e) { fail(e, "Could not translate the transcript", () => void retranslate()); }
    finally { work.finish(id); }
  }

  async function process(allowOneVoice = !detectSpeakers, previous?: { media: Prepared; transcript?: Transcript; warnings: string[]; speakerDetectionDone?: boolean }) {
    if (!source || setupLock.current) return;
    const id = work.start(source, "Processing source audio");
    if (!id) return;
    setNotice(undefined); setWarning(""); setAudition(undefined);
    if (!previous) setSourceDevices({});
    try {
      const plan = await inspectDubSetup(engine, preferredSetupDevice, false, !allowOneVoice && !previous?.speakerDetectionDone);
      setSetupPlan(plan);
      work.check();
      if (plan.requirements.length || plan.steps.length || !plan.status) {
        setNotice({
          severity: "setup", title: "Translate audio setup required", model: "Translate audio",
          message: plan.requirements[0] ?? "Set up the missing tools for this computer before processing.",
          continueWithOneVoice: plan.steps.length === 1 && plan.credentialRequired ? () => void process(true, previous) : undefined,
        });
        return;
      }
      const status = plan.status;
      setSourceDevices(devices => ({ ...devices, translation: plan.translationDevice }));
      const media = previous?.media ?? await invoke<Prepared>("prepare_voice_to_voice_source", { path: source, purpose: "dubbing",
        autoDevice: automaticDevices, jobId: id });
      if (media.separationDevice) setSourceDevices(devices => ({ ...devices, separation: media.separationDevice }));
      previous = { ...previous, media, warnings: previous?.warnings ?? [] };
      work.check();
      let transcript = previous?.transcript ?? await runWhisperx("transcription", status, media.duration, ({ device, cudaDevice }) =>
        invoke<Transcript>("run_transcription", { jobId: id, options: {
          source: media.cleanedPath, start: 0, end: media.duration, model: "small", device, cudaDevice, language: "en", saveProject: false,
        } }));
      work.check();
      const warnings = [...(previous.warnings.length ? previous.warnings : transcript.warnings ?? [])];
      previous = { ...previous, media, transcript, warnings };
      if (!allowOneVoice && !previous.speakerDetectionDone) {
        try {
          transcript = await runWhisperx("speakers", status, media.duration, ({ device, cudaDevice }) =>
            invoke<Transcript>("detect_transcript_speakers", { device, cudaDevice, project: transcript, jobId: id, saveProject: false }));
        } catch (error) {
          work.check();
          if (error instanceof CpuDubbingSetupError) throw error;
          const diagnostic = lastDiagnostic(error);
          appendLog(`Translate audio: Speaker detection failed. ${diagnostic}`);
          setNotice({
            severity: "failure", title: "Speaker detection failed",
            message: diagnostic || "The transcript is ready. Retry detection or continue with one voice.",
            retry: () => void process(false, { media, transcript, warnings }),
            continueWithOneVoice: () => void process(true, { media, transcript, warnings }),
          });
          return;
        }
      } else if (allowOneVoice) {
        setSourceDevices(previous => ({ ...previous, speakers: "Skipped" }));
      }
      work.check();
      previous = { media, transcript, warnings, speakerDetectionDone: !allowOneVoice };
      await reviewTranscript(id, media, transcript, warnings, allowOneVoice);
    } catch (e) {
      if (e instanceof CpuDubbingSetupError) {
        setForceCpuSetup(true);
        setNotice({ severity: "setup", title: "CPU fallback setup required", message: e.message, model: "Translate audio",
          retry: () => void process(allowOneVoice, previous) });
      } else if (String(e).includes("set up the Bandit CPU runtime")) {
        setNotice({ severity: "setup", title: "Dialogue separation needs more GPU memory",
          message: "Free GPU memory and try again, or choose CPU in Bandit setup.", model: "BANDIT", retry: () => void process(allowOneVoice, previous) });
      } else {
        fail(e, "Source processing failed", () => void process(allowOneVoice, previous));
      }
    }
    finally { work.finish(id); }
  }
  function markPronunciationEdits(ids: Iterable<string>) {
    setDirtyNameCues(previous => previous === null ? null : [...new Set([...previous, ...ids])]);
  }
  function editCue(id: string, change: Partial<Pick<DubCue, "translation" | "speaker">>) {
    if (work.blocked() || needsTranslation) return;
    ensureDraft();
    setAudition(undefined);
    if (change.speaker && !voices[change.speaker]) {
      setVoicesConfirmed(false);
      setTab("voices");
    }
    setCues(previous => previous.map(cue => cue.id === id ? { ...cue, ...change } : cue));
    setApproved(false);
    if (change.translation !== undefined && cues.some(cue => cue.id === id && cue.translation !== change.translation)) {
      markPronunciationEdits([id]);
    }
  }
  function replaceCueTranslations(changes: Map<string, string>) {
    if (work.blocked() || setupLock.current || needsTranslation || !changes.size) return false;
    ensureDraft();
    setAudition(undefined);
    setCues(previous => previous.map(cue => {
      const translation = changes.get(cue.id);
      return translation === undefined ? cue : { ...cue, translation, speech: undefined, take: undefined };
    }));
    setApproved(false);
    markPronunciationEdits(cues.filter(cue => changes.has(cue.id) && changes.get(cue.id) !== cue.translation).map(cue => cue.id));
    if (voicesConfirmed) setTab("transcript");
    return true;
  }

  function applyCueCorrections(corrections: TranscriptCorrection[]) {
    if (work.blocked() || setupLock.current || needsTranslation || !corrections.length ||
        corrections.some(({ cue, source, translation }) => !cues.includes(cue)
          || !source.trim() || Array.from(source).length > 1200
          || !translation.trim() || Array.from(translation).length > 800)) return false;
    const changes = new Map(corrections.map(change => [change.cue.id, change]));
    ensureDraft();
    setAudition(undefined);
    setCues(previous => previous.map(cue => {
      const change = changes.get(cue.id);
      if (!change) return cue;
      if (change.translation === cue.translation) return { ...cue, source: change.source };
      return { ...cue, source: change.source, translation: change.translation, speech: undefined, take: undefined };
    }));
    setApproved(false);
    markPronunciationEdits(corrections.filter(change => change.source !== change.cue.source ||
      change.translation !== change.cue.translation).map(change => change.cue.id));
    if (voicesConfirmed) setTab("transcript");
    return true;
  }

  async function previewCueCorrections(corrections: Pick<TranscriptCorrection, "cue" | "source">[]) {
    if (!corrections.length || corrections.some(({ cue }) => !cues.includes(cue)) || needsTranslation || setupLock.current) {
      throw new Error("Open a current translated passage to correct it.");
    }
    const id = work.start(source, "Retranslating corrected lines");
    if (!id) throw new Error("Wait for the current audio job to finish.");
    setNotice(undefined);
    setAudition(undefined);
    const revised = new Map(corrections.map(({ cue, source }) => [cue.id, source]));
    const context = (cue: DubCue | undefined) => cue
      ? { text: revised.get(cue.id) ?? cue.source, speaker: cue.speaker } : null;
    const lines = cues.flatMap((cue, index) => {
      const corrected = revised.get(cue.id);
      return corrected === undefined ? [] : [{
        cue: { ...cue, source: corrected },
        previousSource: cue.source,
        preceding: context(cues[index - 1]),
        following: context(cues[index + 1]),
      }];
    });
    try {
      const translations = await invoke<string[]>("translate_corrected_audio_lines", {
        lines, targetLanguage: translatedLanguage, jobId: id,
      });
      work.check();
      if (translations.length !== lines.length) throw new Error("The translation preview was incomplete.");
      return new Map(lines.map(({ cue }, index) => [cue.id, translations[index]]));
    } finally { work.finish(id); }
  }
  function flagName(cue: DubCue, word: string, sourceWord: string) {
    if (work.blocked() || needsTranslation || !word || word.length > 100 || sourceWord.length > 100 ||
        !mentionCount(word, [cue])) return;
    ensureDraft();
    setAudition(undefined);
    const existing = names.find(name => name.word.toLowerCase() === word.toLowerCase());
    const readings = [...new Set([sourceWord, ...(existing?.readings ?? [])])]
      .filter(value => value && value !== word).slice(0, 3);
    setNames([{ manual: true, word, sourceWord, cueId: cue.id, readings,
      customReadings: existing && customPronunciations(existing), selected: existing?.selected ?? null },
      ...names.filter(item => item !== existing)]);
    if (voicesConfirmed && approved) setTab("pronunciations");
  }

  async function retryCues(selection: DubCue[], provider: TranslationProvider) {
    const index = cues.indexOf(selection[0]);
    if (index < 0 || !selection.every((cue, offset) => cues[index + offset] === cue) || needsTranslation || setupLock.current) {
      throw new Error("Open a current translated passage to retry it.");
    }
    const id = work.start(source, selection.length === 1 ? "Retranslating line" : "Retranslating speaker turn");
    if (!id) throw new Error("Wait for the current audio job to finish.");
    setNotice(undefined);
    setAudition(undefined);
    const context = (line: DubCue | undefined) => line ? { text: line.source, speaker: line.speaker } : null;
    try {
      const result = await invoke<Retranslation>("retry_audio_translation", {
        cues: selection, preceding: context(cues[index - 1]), following: context(cues[index + selection.length]),
        targetLanguage: translatedLanguage, provider, jobId: id,
      });
      work.check();
      return result;
    } finally { work.finish(id); }
  }

  function applyCueRetry(selection: DubCue[], result: Retranslation) {
    if (work.blocked() || needsTranslation || selection.length !== result.translations.length ||
        !selection.every(cue => cues.includes(cue))) return false;
    const replacements = new Map(selection.map((cue, index) => [cue.id, result.translations[index]]));
    const updated = cues.map(line => {
      const translation = replacements.get(line.id);
      return translation !== undefined && translation !== line.translation
        ? { ...line, translation, speech: undefined, take: undefined } : line;
    });
    ensureDraft();
    setAudition(undefined);
    setCues(updated);
    setNames(previous => {
      const retained = previous.flatMap(name => {
        if (!replacements.has(name.cueId)) return [name];
        const match = pronunciationCue(name, updated);
        return match ? [{ ...name, cueId: match.id }] : [];
      });
      const words = new Set(retained.map(name => name.word.toLowerCase()));
      return [...retained, ...result.names.filter(name => !words.has(name.word.toLowerCase()))];
    });
    return true;
  }

  async function approve() {
    if (!transcriptReady || !voicesConfirmed || work.blocked()) return;
    ensureDraft();
    let reviewed = names;
    const pending = dirtyNameCues === null ? cues : cues.filter(cue => dirtyNameCues.includes(cue.id));
    if (pending.length) {
      const id = work.start(source, "Checking edited pronunciations");
      if (!id) return;
      setNotice(undefined);
      try {
        const flags = await invoke<DubName[]>("review_audio_pronunciations", { jobId: id, cues: pending, targetLanguage: translatedLanguage });
        work.check();
        const affected = new Set(pending.map(cue => cue.id));
        const flagsByWord = new Map(flags.map(name => [name.word.toLowerCase(), name]));
        for (const name of names) {
          const cue = pronunciationCue(name, cues);
          if (!cue) continue;
          const word = name.word.toLowerCase();
          const refreshed = flagsByWord.get(word);
          const updated = affected.has(name.cueId) && !name.manual && refreshed?.cueId === cue.id ? refreshed : name;
          flagsByWord.set(word, { ...updated, cueId: cue.id, customReadings: customPronunciations(name), selected: name.selected });
        }
        const cueOrder = new Map(cues.map((cue, index) => [cue.id, index]));
        reviewed = [...flagsByWord.values()].sort((a, b) => (cueOrder.get(a.cueId) ?? 0) - (cueOrder.get(b.cueId) ?? 0));
        setNames(reviewed);
      } catch (e) { fail(e, "Could not review pronunciations", () => void approve()); return; }
      finally { work.finish(id); }
    }
    setDirtyNameCues([]);
    setApproved(true);
    setTab("pronunciations");
    void preparePronunciations(reviewed);
  }
  function useReading(word: string, reading: string, saveCustom = false) {
    if (!voicesConfirmed || !approved || (work.blocked() && !preparingPronunciations)) return;
    ensureDraft();
    setNames(previous => previous.map(name => {
      if (name.word !== word) return name;
      const customReadings = customPronunciations(name);
      const addReading = saveCustom && reading !== name.word && !name.readings.includes(reading) && !customReadings.includes(reading);
      return { ...name, selected: reading, customReadings: addReading ? [...customReadings, reading] : customReadings };
    }));
  }
  function useSuggestions() {
    if (!voicesConfirmed || !approved || (work.blocked() && !preparingPronunciations)) return;
    ensureDraft();
    setNames(previous => previous.map(name => ({ ...name, selected: name.selected ?? name.readings[0] ?? name.word })));
  }
  async function checkEngine() {
    const speechRuntime = engine === "qwen" ? undefined : dubEngineRuntime[engine];
    return await settingsReady("audio_generation_status", { model: "qwen_06" }, "Qwen3-TTS · 0.6B CustomVoice") &&
      (!speechRuntime || await settingsReady("audio_generation_status", { model: speechRuntime.model }, speechRuntime.label));
  }
  function pronunciationSample(name: DubName, cue: DubCue, reading: string) {
    const duration = Math.max(0.5, Math.min(20, cue.end - cue.start));
    const sample = { ...cue, start: 0, end: duration, speech: spokenCue(cue, [{ ...name, selected: reading }]) };
    const cacheKey = JSON.stringify([prepared?.originalPath, sample.id, sample.speech, sample.end, sample.take ?? 0,
      voices[cue.speaker], engine, translatedLanguage]);
    return { sample, cacheKey };
  }

  function isPronunciationPrepared(name: DubName, cue: DubCue, reading: string) {
    return previews.current.has(pronunciationSample(name, cue, reading).cacheKey);
  }

  async function cachePreview(cacheKey: string, path: string) {
    const response = await fetch(localAssetSrc(path));
    if (!response.ok) throw new Error("Could not read the generated pronunciation.");
    const bytes = await response.arrayBuffer();
    work.check();
    if (!bytes.byteLength) throw new Error("The generated pronunciation was empty.");
    const cache = previews.current;
    const clip = { path, bytes };
    cache.set(cacheKey, clip);
    let total = Array.from(cache.values()).reduce((size, entry) => size + entry.bytes.byteLength, 0);
    for (const [key, entry] of cache) {
      if (total <= 128 * 1024 * 1024) break;
      cache.delete(key);
      total -= entry.bytes.byteLength;
    }
    return clip;
  }

  async function preparePronunciations(reviewed: DubName[]) {
    if (!prepared) return;
    const pending = new Map<string, DubCue>();
    for (const name of reviewed) {
      const cue = pronunciationCue(name, cues);
      if (!cue || !voices[cue.speaker]) continue;
      for (const reading of new Set([...(name.selected ? [name.selected] : []), ...name.readings, ...customPronunciations(name), name.word])) {
        const { sample, cacheKey } = pronunciationSample(name, cue, reading);
        if (!previews.current.has(cacheKey)) pending.set(cacheKey, sample);
      }
    }
    if (!pending.size) return;
    const id = work.start(source, "Preparing pronunciation previews");
    if (!id) return;
    setPreparingPronunciations(true);
    setNotice(undefined);
    try {
      if (!await checkEngine()) return;
      const clips = [...pending];
      for (let start = 0; start < clips.length; start += 12) {
        work.check();
        work.report(`Preparing pronunciation clips ${start + 1}–${Math.min(start + 12, clips.length)} of ${clips.length}`);
        const batch = clips.slice(start, start + 12);
        const samples = batch.map(([, sample], i) => ({ ...sample, id: `pronunciation-${i}` }));
        const paths = await invoke<(string | null)[]>("prepare_dub_pronunciations", { jobId: id, options: {
          sourcePath: prepared.originalPath, outputName: "pronunciations.wav",
          duration: Math.max(...samples.map(cue => cue.end)), cues: samples,
          voices: Object.fromEntries(samples.map(cue => [cue.speaker, voices[cue.speaker]])),
          engine, targetLanguage: translatedLanguage,
        } });
        work.check();
        for (const [index, path] of paths.entries()) {
          if (path && batch[index]) await cachePreview(batch[index][0], path);
        }
      }
    } catch (e) {
      fail(e, "Could not prepare all pronunciation clips", () => void preparePronunciations(reviewed));
    } finally { setPreparingPronunciations(false); work.finish(id); }
  }

  async function playReading(name: DubName, cue: DubCue, reading: string, key: string) {
    if (!prepared || needsTranslation || !voicesConfirmed || !approved || !reading.trim() || !voices[cue.speaker]) return;
    const { sample, cacheKey } = pronunciationSample(name, cue, reading);
    const cache = previews.current;
    const cached = cache.get(cacheKey);
    if (cached) {
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      setAudition({ key, ...cached, id: ++replayId.current });
      return;
    }
    const id = work.start(source, "Preparing pronunciation preview");
    if (!id) return;
    setNotice(undefined); setAudition(undefined);
    try {
      if (!await checkEngine()) return;
      work.check();
      const path = await invoke<string>("preview_audio_translation", { jobId: id, options: {
        sourcePath: prepared.originalPath, outputName: "preview.wav", duration: sample.end, cues: [sample],
        voices: { [cue.speaker]: voices[cue.speaker] }, engine, targetLanguage: translatedLanguage,
      } });
      work.check();
      const clip = await cachePreview(cacheKey, path);
      setAudition({ key, ...clip, id: ++replayId.current });
    } catch (e) { fail(e, "Pronunciation preview failed"); }
    finally { work.finish(id); }
  }
  async function render() {
    if (!ready || !prepared || !source) return;
    const id = work.start(source, result ? "Updating affected lines" : "Rendering dub");
    if (!id) return;
    setNotice(undefined); setAudition(undefined);
    try {
      if (!await checkEngine()) return;
      work.check();
      const options: DubOptions = { sourcePath: prepared.originalPath, duration: prepared.duration, outputName,
        cues: cues.map(cue => ({ ...cue, speech: spokenCue(cue, names) })), voices, engine, pronunciations: names, targetLanguage: translatedLanguage };
      const saved = await invoke<DubResult>("render_audio_translation", { options, previousProject: result?.projectPath ?? previousProject.current, jobId: id });
      if (draftId && await history.changeStatus(draftId, "finished")) setDraftId("");
      previousProject.current = undefined;
      void history.refresh();
      setResult(saved); setTab("transcript"); setReview(true);
      const shifted = saved.timing.cues.some(cue => cue.start - (cues.find(sourceCue => sourceCue.id === cue.id)?.start ?? cue.start) > 0.15);
      setWarning(shifted ? "Some lines needed extra room to finish. Their subtitles follow the rendered speech timing." : "");
      setNotice({ severity: "success", title: "Dub ready", message: "Your dubbed audio and project were saved to the Audio output folder." });
      setNotification({ id: ++notificationId.current, kind: "success" });
    } catch (e) { fail(e, "Dub rendering failed", () => void render()); }
    finally { work.finish(id); }
  }
  async function exportResult(subtitles: boolean) {
    if (!result) return;
    try {
      const path = subtitles
        ? await invoke<string>("export_transcript", { path: `${sourceName(outputName)}.srt`, text: subtitleText(result), media: "audio" })
        : await invoke<string>("export_audio_translation", { projectPath: result.projectPath, outputName });
      setNotice({ severity: "success", title: subtitles ? "Subtitles exported" : "Dub exported", message: path });
    } catch (e) { fail(e, subtitles ? "Subtitle export failed" : "Audio export failed"); }
  }
  return { work, setupPlan, setupError, setupStep, checkSetup, installSetup, detectSpeakers, setDetectSpeakers,
    source, prepared, cues, names, voices, engine, setEngine: changeEngine, targetLanguage, translatedLanguage, changeTargetLanguage, needsTranslation, outputName, setOutputName: changeOutputName,
    tab, setTab, voicesConfirmed, confirmVoices, approved, transcriptReady, ready, result, resultIsCurrent, review, setReview, notice, warning, sourceDevices, audition,
    notification, reset, select, choose, openProject, openResult, resumeDraft, archiveDraft, draftId, history, originalPreview, process, editCue, replaceCueTranslations, previewCueCorrections, applyCueCorrections, retryCues, applyCueRetry, flagName, approve, useReading,
    useSuggestions, playReading, isPronunciationPrepared, preparingPronunciations, render, exportResult, selectVoice, retranslate,
    previewVoice: (speaker: string) => previewPresetVoice(jobs, "qwen_06", speaker, targetLanguage),
    previewFailed: (error: unknown) => fail(error, "Audio preview unavailable"),
  };
}
