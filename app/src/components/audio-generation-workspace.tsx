import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { Popover } from "radix-ui";
import {
  Timer,
  RefreshCw,
  FolderOpen,
  UserRound,
  Play,
  Pause,
  ChevronDown,
  LoaderCircle,
  X,
} from "lucide-react";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { LogPanel } from "@/components/log-panel";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import {
  GenerativePromptBox,
  ModelPicker,
} from "@/components/generative-controls";
import { FieldLabel, FormRow, InfoTooltip, RangeControl, SwitchRow, SecondaryButton, SelectControl } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { InspectorPopover } from "@/components/inspector-popover";
import { AudioStemTracks } from "@/components/previews/audio-stem-tracks";
import { AudioPlaybackSpeed } from "@/components/audio-playback-preferences";
import { Badge } from "@/components/ui/badge";
import { formatAudioLibraryDate } from "@/lib/audio-library";
import { AudioPreview } from "@/components/previews/audio-preview";
import {
  createAudioContext,
  decodeAudioBuffer,
  drawWaveform,
  getWaveformPeaks,
} from "@/lib/audio-waveform";
import { fileName, localAssetSrc } from "@/lib/media-utils";
import { generationModels } from "@/hooks/use-audio-generation";
import type {
  AudioGeneration,
  GenerationModel,
  VoiceMode,
} from "@/hooks/use-audio-generation";
import type { useAudioTools } from "@/hooks/use-audio-tools";
import type { Transcription } from "@/hooks/use-transcription";

type Preview = ReturnType<typeof useAudioTools>;
const languages = [
  "Auto",
  "Chinese",
  "English",
  "Japanese",
  "Korean",
  "German",
  "French",
  "Russian",
  "Portuguese",
  "Spanish",
  "Italian",
];
const speakers = [
  "Ryan",
  "Aiden",
  "Vivian",
  "Serena",
  "Uncle_Fu",
  "Dylan",
  "Eric",
  "Ono_Anna",
  "Sohee",
];
function PromptNote({
  label,
  value,
  onChange,
  children,
  settingsOpen,
  onOpenChange,
}: {
  settingsOpen: boolean;
  onOpenChange?: (open: boolean) => void;
  label: string;
  value: string;
  onChange: (value: string) => void;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (settingsOpen) setOpen(false); }, [settingsOpen]);
  return (
    <Popover.Root open={open && !settingsOpen} onOpenChange={next => { setOpen(next); onOpenChange?.(next); }}>
      <Popover.Trigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={label}
          title={label}
        >
          <UserRound aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="audio-prompt-note"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          aria-label={label}
          data-help={Boolean(children) || undefined}
        >
          <header className="audio-prompt-note-heading"><h3><FieldLabel help={label === "Reference transcript" ? "Enter the exact words spoken in the reference recording to improve cloning accuracy." : "Describe the desired voice and delivery. VoiceDesign creates a voice from this description; 1.7B CustomVoice uses it as a delivery instruction."}>{label}</FieldLabel></h3><Popover.Close asChild><Button type="button" variant="ghost" size="icon" aria-label={`Close ${label.toLowerCase()}`}><X aria-hidden="true" /></Button></Popover.Close></header>
            <textarea
              aria-label={label}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              rows={5}
            />
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
function ReferencePreview({ path, compact = false, autoPlay = false, onPlayed, active = true, onActivate, label = "Reference" }: {
  path: string; compact?: boolean; autoPlay?: boolean; onPlayed?: () => void;
  active?: boolean; onActivate?: () => void; label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const redraw = useRef<(() => void) | null>(null);
  const playback = useRef<{ context: AudioContext; buffer: AudioBuffer; source?: AudioBufferSourceNode; start: number; offset: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState("");
  const starting = useRef(false);
  const playRequest = useRef(0);
  function pause() {
    ++playRequest.current;
    const p = playback.current;
    if (!p?.source) return;
    p.offset = Math.min(p.buffer.duration, p.offset + p.context.currentTime - p.start);
    p.source.onended = null; p.source.stop(); p.source.disconnect(); p.source = undefined;
    setTime(p.offset); setPlaying(false);
  }
  async function play() {
    const p = playback.current;
    if (!p || starting.current || p.source) return;
    starting.current = true;
    const request = ++playRequest.current;
    try {
      onActivate?.();
      await p.context.resume();
      if (playback.current !== p || request !== playRequest.current) return;
      if (p.offset >= p.buffer.duration) p.offset = 0;
      const source = p.context.createBufferSource(); source.buffer = p.buffer; source.connect(p.context.destination);
      p.source = source; p.start = p.context.currentTime;
      source.onended = () => {
        if (playback.current === p && p.source === source) {
          source.disconnect(); p.source = undefined; p.offset = 0; setPlaying(false); setTime(0);
        }
      };
      source.start(0, p.offset); setPlaying(true); setError("");
    } catch (e) { if (playback.current === p) setError(String(e)); }
    finally { starting.current = false; }
  }
  function seek(next: number) {
    const p = playback.current; if (!p) return;
    const wasPlaying = Boolean(p.source); pause();
    p.offset = Math.max(0, Math.min(p.buffer.duration, next)); setTime(p.offset);
    if (wasPlaying && p.offset < p.buffer.duration) void play();
  }
  useEffect(() => {
    const abort = new AbortController(); let context: AudioContext;
    let observer: ResizeObserver | undefined;
    setPlaying(false); setTime(0); setDuration(0); setError("");
    try { context = createAudioContext(); } catch (e) { setError(String(e)); return; }
    void decodeAudioBuffer(context, localAssetSrc(path), abort.signal).then(buffer => {
      if (abort.signal.aborted) return;
      playback.current = { context, buffer, start: 0, offset: 0 }; setDuration(buffer.duration);
      const el = canvas.current;
      if (el) {
        const peaks = getWaveformPeaks(buffer);
        const draw = () => {
          const rect = el.getBoundingClientRect(); const scale = window.devicePixelRatio || 1;
          el.width = Math.max(1, Math.round(rect.width * scale)); el.height = Math.max(1, Math.round(rect.height * scale));
          const ctx = el.getContext("2d"); if (!ctx) return;
          ctx.setTransform(scale, 0, 0, scale, 0, 0);
          drawWaveform(ctx, rect.width, rect.height, peaks, false, 0, buffer.duration, buffer.duration,
            getComputedStyle(el).getPropertyValue("--app-accent").trim(), undefined, playback.current ? playback.current.offset + (playback.current.source ? playback.current.context.currentTime - playback.current.start : 0) : 0);
        };
        redraw.current = draw;
        observer = new ResizeObserver(draw); observer.observe(el); draw();
      }
      if (autoPlay) void play().finally(() => onPlayed?.());
    }).catch(e => { if (!abort.signal.aborted) setError(String(e)); });
    return () => {
      redraw.current = null; ++playRequest.current; abort.abort(); observer?.disconnect();
      const p = playback.current;
      if (p?.context === context) { if (p.source) { p.source.onended = null; p.source.stop(); p.source.disconnect(); } playback.current = null; }
      void context.close().catch(() => {});
    };
  }, [path]);
  useEffect(() => { redraw.current?.(); }, [time]);
  useEffect(() => { if (!active) pause(); }, [active]);
  useEffect(() => {
    if (!playing) return;
    let frame: number;
    const tick = () => { const p = playback.current; if (p) setTime(Math.min(p.buffer.duration, p.offset + p.context.currentTime - p.start)); frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [playing]);
  return <section className="audio-reference-preview" data-compact={compact || undefined} aria-label={`${label} audio preview`}>
    {!compact && <header><span>{fileName(path)}</span><code>{time.toFixed(1)} / {duration.toFixed(1)} s</code></header>}
    <div>
      <Button type="button" size="icon" variant="ghost" disabled={!duration}
        aria-label={`${playing ? "Pause" : "Play"} ${label.toLowerCase()}${compact ? " sample" : ""}`} onClick={() => playing ? pause() : void play()}>
        {playing ? <Pause /> : <Play />}
      </Button>
      <div className="audio-reference-waveform" role="slider" tabIndex={duration ? 0 : -1}
        aria-label={`${label} playback position`} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={time}
        aria-valuetext={`${time.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        onPointerDown={event => { const r = event.currentTarget.getBoundingClientRect(); if (r.width) seek((event.clientX - r.left) / r.width * duration); }}
        onKeyDown={event => { const next = event.key === "Home" ? 0 : event.key === "End" ? duration : event.key === "ArrowLeft" ? time - 1 : event.key === "ArrowRight" ? time + 1 : null; if (next !== null) { event.preventDefault(); seek(next); } }}>
        <canvas ref={canvas} aria-label={`${label} waveform`} />
        {duration > 0 && <span className="audio-reference-playhead" style={{ left: `${time / duration * 100}%` }} />}
      </div>
    </div>
    {error && <small role="alert">Audio preview unavailable: {error}</small>}
  </section>;
}
function VoicePicker({
  generation: g,
  ready,
}: {
  generation: AudioGeneration;
  ready: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [samples, setSamples] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState("");
  const [autoPlay, setAutoPlay] = useState("");
  const [activeSpeaker, setActiveSpeaker] = useState("");
  useEffect(() => { if (open) { void g.refresh("qwen_06"); void g.refresh("qwen_17"); } }, [open, g.refresh]);
  const menuOpen = useRef(open);
  menuOpen.current = open;
  useEffect(() => {
    setSamples({});
    setAutoPlay("");
  }, [g.options.model]);
  const [error, setError] = useState("");
  async function sample(speaker: string) {
    setActiveSpeaker(speaker);
    setLoading(speaker);
    setError("");
    try {
      const path = await g.previewVoice(speaker);
      if (menuOpen.current) setAutoPlay(speaker);
      setSamples((old) => ({ ...old, [speaker]: path }));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading("");
    }
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setAutoPlay("");
      }}
    >
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="outline"
          className="sidebar-select-trigger audio-voice-trigger"
          disabled={g.generating || Boolean(g.busy)}
        >
          {g.library.voices.find(v => v.id === g.selectedVoice)?.name ?? (g.voiceMode === "preset" ? g.options.speaker.replace(/_/g, " ") : "Choose voice…")}
          <ChevronDown aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="audio-voice-choices"
          side="bottom"
          align="start"
          sideOffset={4}
          aria-label="Voice choices"
        >
          {([['cloned','Cloned voices'],['created','Created voices']] as const).map(([kind,title]) => g.library.voices.some(v => v.kind === kind) && <div key={kind}>
            <p className="audio-voice-group">{title}</p>
            {g.library.voices.filter(v => v.kind === kind).length ? g.library.voices.filter(v => v.kind === kind).map(voice => <div className="audio-voice-choice" key={voice.id}>
              <Button variant="ghost" title={voice.name} aria-pressed={g.selectedVoice === voice.id} onClick={() => { void g.useSavedVoice(voice); setOpen(false); }}>{voice.name}</Button>
              <ReferencePreview compact path={voice.path} label={voice.name} active={activeSpeaker === voice.id} onActivate={() => setActiveSpeaker(voice.id)} />
            </div>) : <p className="audio-voice-empty">No saved voices</p>}
          </div>)}
          <p className="audio-voice-group">Preset voices</p>
          {speakers.map((speaker) => (
            <div className="audio-voice-choice" key={speaker}>
              <Button
                type="button"
                variant="ghost"
                aria-pressed={g.voiceMode === "preset" && g.options.speaker === speaker}
                onClick={() => {
                  if (g.voiceMode !== "preset") { g.mode("preset"); g.update({ model: g.statuses.qwen_06?.installed ? "qwen_06" : g.statuses.qwen_17?.installed ? "qwen_17" : "qwen_06", speaker }); }
                  else g.update({ speaker });
                  setOpen(false);
                }}
              >
                {speaker.replace(/_/g, " ")}
              </Button>
              {samples[speaker] ? (
                <ReferencePreview
                  key={samples[speaker]}
                  path={samples[speaker]}
                  label={speaker.replace(/_/g, " ")}
                  active={activeSpeaker === speaker}
                  onActivate={() => setActiveSpeaker(speaker)}
                  autoPlay={autoPlay === speaker}
                  onPlayed={() => setAutoPlay("")}
                  compact
                />
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Play ${speaker.replace(/_/g, " ")} sample`}
                    title="Generate a local voice sample on first use"
                    disabled={
                      !ready ||
                      Boolean(loading) ||
                      g.generating ||
                      Boolean(g.busy)
                    }
                    onClick={() => void sample(speaker)}
                  >
                    {loading === speaker ? (
                      <LoaderCircle className="animate-spin" />
                    ) : (
                      <Play />
                    )}
                  </Button>
                  <span className="audio-voice-unsampled" aria-hidden="true" />
                </>
              )}
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function AudioGenerationWorkspace({
  generation: g,
  settingsOpen,
  preview,
  transcription,
  onSettings,
  log,
}: {
  generation: AudioGeneration;
  settingsOpen: boolean;
  preview: Preview;
  transcription: Transcription;
  log: string[];
  onSettings: (model: GenerationModel) => void;
}) {
  const [variationSpeed, setVariationSpeed] = useState(1);
  const [variationLoop, setVariationLoop] = useState(false);
  const variationOutputs = useMemo(() => g.result?.outputs.map(t => ({ ...t, details: `Seed ${t.seed}` })) ?? [], [g.result]);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [saveVoiceOpen, setSaveVoiceOpen] = useState(false);
  const [voiceName, setVoiceName] = useState("");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceSaveError, setVoiceSaveError] = useState("");
  const [savingVoice, setSavingVoice] = useState(false);
  function beginSaveVoice() {
    setVoiceName(""); setVoiceSaveError("");
    setVoiceTranscript(g.review && g.result?.options.model === "qwen_design" ? g.result.options.prompt : g.options.referenceText);
    setSaveVoiceOpen(true);
  }
  const o = g.options;
  const sound = o.model === "stable_audio";
  const output = g.result?.outputs[g.take];
  const reviewing = g.review && Boolean(g.result);
  const ready = g.statuses[o.model]?.installed;
  const clone = g.voiceMode === "clone" && !sound;
  const instructionUnsupported =
    o.model === "qwen_06" && Boolean(o.instruction.trim());
  const disabled =
    g.generating ||
    Boolean(g.busy) ||
    !ready ||
    !o.prompt.trim() ||
    instructionUnsupported ||
    (!sound && g.voiceMode === "design" && !o.instruction.trim()) ||
    (clone && (!o.referencePath || !o.referenceText.trim()));
  const status = g.running ? (
    <SidebarAlert
      severity="running"
      title={sound ? "Generating sound effects" : "Generating voice"}
      progress={g.running.progress || undefined}
      actions={
        <Button
          variant="outline"
          disabled={g.running.cancelling}
          onClick={g.cancel}
        >
          Cancel
        </Button>
      }
    >
      <p>{g.running.cancelling ? "Cancellation requested…" : g.running.step}</p>
    </SidebarAlert>
  ) : g.error ? (
    <SidebarAlert
      severity="failure"
      title="Audio generation failed"
      detail={g.error
        .split(/\r?\n/)
        .filter(Boolean)
        .slice(-1)[0]
        ?.slice(0, 240)}
      actions={
        <Button disabled={disabled} onClick={() => void g.run()}>
          Retry
        </Button>
      }
    />
  ) : g.cancelled ? (
    <SidebarAlert severity="cancelled" title="Audio generation cancelled" />
  ) : !reviewing && o.model === "qwen_06" && (descriptionOpen || instructionUnsupported) ? (
    <SidebarAlert severity="setup" title="Instruction support required" actions={<Button onClick={() => { g.update({ model: "qwen_17" }); if (!g.statuses.qwen_17?.installed) onSettings("qwen_17"); }}>{g.statuses.qwen_17?.installed ? "Use 1.7B CustomVoice" : "Set up 1.7B CustomVoice"}</Button>}>
      <p>Voice instructions require 1.7B CustomVoice.</p>
    </SidebarAlert>
  ) : reviewing && output ? (
    <SavedOutputAlert
      path={output.path}
      title="Audio ready"
      description="Your WAV and project were saved to the Audio output folder."
    />
  ) : !ready ? (
    <SidebarAlert
      severity="setup"
      title="Model setup required"
      actions={
        <Button onClick={() => onSettings(o.model)}>Set up model</Button>
      }
    >
      <p>Install the selected model in Settings → Tool catalog → Audio.</p>
    </SidebarAlert>
  ) : null;
  return (
    <section className="workspace audio-workspace audio-generation-workspace">
      <WorkspaceInspector
        title={sound ? "Sound effects" : reviewing && g.result?.options.model === "qwen_design" ? "Designed voice" : "Generate voice"}
        description={
          sound
            ? "Create sound effects locally from an English prompt."
            : "Generate speech from a preset, reference voice or voice description."
        }
        fileName={
          reviewing && g.result ? g.result.options.outputName : o.outputName
        }
        fileExtension=".wav"
        fileNameLocked={Boolean(g.running) || reviewing}
        onFileNameChange={(outputName) => g.update({ outputName })}
        status={status}
        actions={
          <>
            {reviewing && g.result?.options.model === "qwen_design" && <SecondaryButton className="audio-generation-clone-action" onClick={beginSaveVoice}>Save voice…</SecondaryButton>}
            {reviewing && g.result?.options.model === "qwen_design" && <Button className="audio-generation-clone-action" variant="outline" disabled={g.generating} onClick={() => { preview.audioRef.current?.pause(); void g.reuseForCloning(); }}>Use for cloning</Button>}
            <Button
              variant="outline"
              disabled={g.generating}
              onClick={() => void g.openProject()}
            >
              Open project…
            </Button>
            {reviewing && (
              <Button
                disabled={g.generating || !g.enabledTakes.length}
                onClick={() => void g.saveProject()}
              >
                Save project…
              </Button>
            )}
          </>
        }
      >
        {reviewing && g.result ? (
          <>
            <dl className="generation-summary">
              <div>
                <dt><FieldLabel help="The exact text or sound description used for this generation.">Prompt</FieldLabel></dt>
                <dd>{g.result.options.prompt}</dd>
              </div>
              <div>
                <dt><FieldLabel help="The model variant used to generate this saved audio.">Model</FieldLabel></dt>
                <dd>{g.result.options.model === "qwen_design" ? "Qwen3-TTS · 1.7B VoiceDesign" : sound ? "Stable Audio Open Small" : "Qwen3-TTS"}</dd>
              </div>
            </dl>
          </>
        ) : sound ? (
          <>
            <div className="skin-mask-size audio-duration-control"><Timer aria-hidden="true" className="app-icon" /><RangeControl label="Duration" help="Choose 1–11 seconds. Output is stereo at 44.1 kHz." min={1} max={11} step={0.5}
              value={o.duration} displayValue={`${o.duration} s`} onChange={value => g.update({ duration: Number(value) })} /></div>
            <FormRow label="Variations" help="Generate several separate sound samples from the same prompt.">
              <SelectControl
                value={String(o.variations)}
                onChange={(value) => g.update({ variations: Number(value) })}
                disabled={g.generating}
                options={[1, 2, 3, 4].map((count) => ({
                  value: String(count),
                  label: `${count} ${count === 1 ? "take" : "takes"}`,
                }))}
              />
            </FormRow>
            <FormRow
              label="Seed"
              help="Leave blank for a random seed. Each take uses the next seed."
            >
              <Input
                type="number"
                min={0}
                max={4294967295}
                step={1}
                value={o.seed ?? ""}
                placeholder="Random"
                disabled={g.generating}
                onChange={(event) =>
                  g.update({
                    seed:
                      event.target.value === ""
                        ? null
                        : Number(event.target.value),
                  })
                }
              />
            </FormRow>
          </>
        ) : (
          <>
            <FormRow label="Voice mode" help="Choose a preset voice, clone a reference recording, or design a voice from a description.">
              <SelectControl
                value={g.voiceMode}
                disabled={g.generating}
                onChange={(value) => g.mode(value as VoiceMode)}
                options={[
                  { value: "preset", label: "Preset Voice" },
                  { value: "clone", label: "Clone Voice" },
                  { value: "design", label: "Voice Design" },
                ]}
              />
            </FormRow>
            <FormRow label="Language" help="Choose the language of the generated speech. Preset samples use the same English test script.">
              <SelectControl
                value={o.language}
                disabled={g.generating}
                onChange={(language) => g.update({ language })}
                options={languages.map((value) => ({ value, label: value }))}
              />
            </FormRow>
            {(
              <FormRow label="Voice" help="Choose the preset speaker. Play a sample to hear the shared test script and view its real waveform.">
                <VoicePicker generation={g} ready={Boolean(g.voiceMode === "preset" ? ready : g.statuses.qwen_06?.installed || g.statuses.qwen_17?.installed)} />
              </FormRow>
            )}
            {clone && o.referencePath && <SecondaryButton disabled={g.generating} onClick={beginSaveVoice}>Save voice…</SecondaryButton>}
            <InspectorPopover label="Advanced settings" help="Sampling controls. Reset restores the model defaults." disabled={g.generating}>
              {(
                [
                  ["temperature", "Temperature", 0.1, 2, 0.9],
                  ["topP", "Top-p", 0.1, 1, 1],
                  ["repetitionPenalty", "Repetition penalty", 1, 2, 1.05],
                ] as const
              ).map(([field, label, min, max, defaultValue]) => (
                <RangeControl key={field} label={label} min={min} max={max} step={0.05}
                  value={o[field] ?? defaultValue} displayValue={(o[field] ?? defaultValue).toFixed(2)}
                  help={field === "temperature" ? "Higher allows more variation; lower makes generation more predictable. Reset uses the model default." : field === "topP" ? "Higher allows a broader range of possible speech tokens. Reset uses the model default." : "1.0 adds no penalty; higher values discourage repetition more strongly. Reset uses the model default."}
                  onChange={value => g.update({ [field]: Number(value) })} />
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  g.update({
                    temperature: null,
                    topP: null,
                    repetitionPenalty: null,
                  })
                }
              >
                Reset advanced settings
              </Button>
            </InspectorPopover>
          </>
        )}
        {g.reuseError && <p role="alert" className="audio-generation-reuse-error">{g.reuseError}</p>}
      </WorkspaceInspector>
      <div className="media-workspace-main">
        {reviewing && output ? (
          <>
            <MediaSourceBar name={fileName(output.path)} path={output.path}
              metadata={sound ? "Stereo · 44.1 kHz WAV" : "Mono · 24 kHz WAV"}
              actions={<SecondaryButton type="button" onClick={() => {
                preview.audioRef.current?.pause(); g.setReview(false);
              }}>Back to tool</SecondaryButton>} />
            <div className="preview-stack audio-preview-stack">
              {variationOutputs.length > 1 ? <AudioStemTracks label="Generated variations" key={g.result!.projectPath} outputs={variationOutputs} independent insetWaveforms
                initialEnabled={g.enabledTakes} onEnabledChange={g.setEnabledTakes} speed={variationSpeed} onSpeedChange={setVariationSpeed} loopPlayback={variationLoop}
                renderSettings={onChange => <><AudioPlaybackSpeed value={variationSpeed} onChange={onChange} /><SwitchRow checked={variationLoop} onCheckedChange={setVariationLoop}>Loop playback</SwitchRow></>} /> : <AudioPreview
                startInput={null}
                transcription={transcription}
                audioTools={preview}
                showCaptions={false}
                showOutputRange={false}
              />}
            </div>
          </>
        ) : (
          <div className="audio-generation-stage">
            <div className="audio-generation-composer">
              <GenerativePromptBox
                prompt={o.prompt}
                placeholder={
                  sound
                    ? "Describe the sound you want to create…"
                    : "Enter the words you want spoken…"
                }
                submitTitle={
                  sound ? "Generate sound effects" : "Generate voice"
                }
                isRunning={Boolean(g.running)}
                disabled={disabled}
                onPromptChange={(prompt) => g.update({ prompt })}
                onSubmit={() => void g.run()}
                onCancel={g.cancel}
                modelPicker={
                  <ModelPicker
                    value={o.model}
                    options={(sound ? ["stable_audio"] : g.voiceMode === "clone" ? ["qwen_clone_06", "qwen_clone_17"] : g.voiceMode === "design" ? ["qwen_design"] : ["qwen_06", "qwen_17"]).map(model => ({ value: model, label: generationModels[model as GenerationModel] }))}
                    onChange={model => g.update({ model: model as GenerationModel, instruction: model === "qwen_06" ? "" : o.instruction })}
                    disabled={g.generating}
                  />
                }
                utilities={
                  !sound && (
                    <>
                      {clone && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={g.generating}
                          aria-label="Choose reference audio"
                          onClick={() => void g.chooseReference()}
                        >
                          <FolderOpen aria-hidden="true" />
                        </Button>
                      )}
                      <PromptNote settingsOpen={settingsOpen} onOpenChange={next => { if (next) setDescriptionOpen(true); }}
                        label={
                          clone ? "Reference transcript" : "Voice description"
                        }
                        value={clone ? o.referenceText : o.instruction}
                        onChange={(value) =>
                          g.update(
                            clone
                              ? { referenceText: value }
                              : { instruction: value },
                          )
                        }
                      >
                      </PromptNote>
                    </>
                  )
                }
              />
              {clone && o.referencePath && (
                <ReferencePreview path={o.referencePath} />
              )}
              {g.result && (
                <Button
                  className="audio-generation-return"
                  variant="ghost"
                  onClick={() => {
                    g.setReview(true);
                    void g.selectTake(g.take);
                  }}
                >
                  Review generated audio
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      <aside className="audio-library" aria-label={sound ? "Generated sound effects library" : "Generated voices library"}>
        <header><h2><FieldLabel help="Generated audio saved in this profile. Open a result to review its waveform and generation settings.">{sound ? "Sound effects library" : "Voice library"}</FieldLabel></h2>
          <Button size="icon" variant="ghost" aria-label="Refresh audio library" disabled={g.library.loading} onClick={() => void g.library.refresh()}><RefreshCw /></Button></header>
        {g.library.loading && !g.library.audio.length && <p role="status">Loading audio…</p>}
        {g.library.error && <p role="alert">{g.library.error}</p>}
        {!g.library.loading && !g.library.audio.length && <p className="audio-library-empty">{sound ? "Generated sound effects" : "Generated voices"} will appear here.</p>}
        <div className="audio-library-items">{g.library.audio.map(item => <button type="button" className="audio-library-item" key={item.path} disabled={g.generating}
          aria-pressed={output?.path === item.path} onClick={() => { preview.audioRef.current?.pause(); void g.openProject(item.projectPath, item.take); }}>
          <div className="audio-library-item-heading"><strong title={item.label}>{item.label}</strong><small>{item.duration.toFixed(1)} s · {formatAudioLibraryDate(item.createdAt)}</small>{sound && item.variations > 1 && <Badge variant="secondary" aria-label={`${item.variations} variations`}>×{item.variations}</Badge>}</div><span className="audio-library-prompt">{item.prompt}</span>
        </button>)}</div>
      </aside>
      <LogPanel transcription={transcription} lines={log} />
      <Dialog open={saveVoiceOpen} onOpenChange={next => { if (!savingVoice) setSaveVoiceOpen(next); }}><DialogContent className="audio-save-voice-dialog">
        <div className="audio-save-voice-heading"><DialogTitle>Save voice</DialogTitle><InfoTooltip text="Store an owned 0.5–30 second reference and transcript for future cloning." /></div><DialogDescription>Keep this reference in your voice dropdown for future cloning.</DialogDescription>
        <FormRow label="Voice name" help="A name for this voice in the Cloned or Created group."><Input autoFocus maxLength={80} value={voiceName} onChange={event => setVoiceName(event.target.value)} /></FormRow>
        <FormRow label="Reference transcript" help="The exact words spoken in the saved reference. This is reused when cloning."><textarea rows={4} value={voiceTranscript} onChange={event => setVoiceTranscript(event.target.value)} /></FormRow>
        {voiceSaveError && <p role="alert">{voiceSaveError}</p>}
        <Button disabled={savingVoice || !voiceName.trim()} onClick={async () => { setSavingVoice(true); setVoiceSaveError(""); try { await g.saveVoice(voiceName,voiceTranscript); setSaveVoiceOpen(false); } catch(e) { setVoiceSaveError(String(e)); } finally { setSavingVoice(false); } }}>{savingVoice ? "Saving…" : "Save voice"}</Button>
      </DialogContent></Dialog>
    </section>
  );
}
