import { useEffect, useRef, useState } from "react";
import { Popover } from "radix-ui";
import {
  AudioLines,
  FolderOpen,
  UserRound,
  Play,
  Pause,
  ChevronDown,
  LoaderCircle,
  X,
} from "lucide-react";
import { AudioComparisonDialog } from "@/components/audio-comparison-dialog";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { LogPanel } from "@/components/log-panel";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import {
  GenerativePromptBox,
  ModelPicker,
} from "@/components/generative-controls";
import { FieldLabel, FormRow, SecondaryButton, SelectControl } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { InspectorPopover } from "@/components/inspector-popover";
import { AudioPlaybackPreferences } from "@/components/audio-playback-preferences";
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <Popover.Root>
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
            getComputedStyle(el).getPropertyValue("--app-accent").trim());
        };
        observer = new ResizeObserver(draw); observer.observe(el); draw();
      }
      if (autoPlay) void play().finally(() => onPlayed?.());
    }).catch(e => { if (!abort.signal.aborted) setError(String(e)); });
    return () => {
      ++playRequest.current; abort.abort(); observer?.disconnect();
      const p = playback.current;
      if (p?.context === context) { if (p.source) { p.source.onended = null; p.source.stop(); p.source.disconnect(); } playback.current = null; }
      void context.close().catch(() => {});
    };
  }, [path]);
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
          {g.options.speaker.replace(/_/g, " ")}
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
          {speakers.map((speaker) => (
            <div className="audio-voice-choice" key={speaker}>
              <Button
                type="button"
                variant="ghost"
                aria-pressed={g.options.speaker === speaker}
                onClick={() => {
                  g.update({ speaker });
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
  preview,
  transcription,
  onSettings,
  log,
}: {
  generation: AudioGeneration;
  preview: Preview;
  transcription: Transcription;
  log: string[];
  onSettings: (model: GenerationModel) => void;
}) {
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
      <p>Install the selected model in Settings → Audio → Generative.</p>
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
                disabled={g.generating}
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
            {g.result.outputs.length > 1 && (
              <FormRow label="Take" help="Choose which generated sample to review. Each take is saved with its seed.">
                <SelectControl
                  value={String(g.take)}
                  onChange={(value) => void g.selectTake(Number(value))}
                  options={g.result.outputs.map((take, index) => ({
                    value: String(index),
                    label: `${take.label} · Seed ${take.seed}`,
                  }))}
                />
              </FormRow>
            )}
            <InspectorPopover label="Playback settings" help="Adjust preview playback. These controls do not change the saved WAV.">
              <AudioPlaybackPreferences audio={preview} />
            </InspectorPopover>
          </>
        ) : sound ? (
          <>
            <FormRow
              label="Duration"
              help="Choose 1–11 seconds. Output is stereo at 44.1 kHz."
            >
              <div className="audio-generation-duration">
                <AudioLines aria-hidden="true" />
                <input
                  type="range"
                  min={1}
                  max={11}
                  step={0.5}
                  value={o.duration}
                  aria-label="Duration"
                  onChange={(event) =>
                    g.update({ duration: Number(event.target.value) })
                  }
                  disabled={g.generating}
                />
                <code>{o.duration} s</code>
              </div>
            </FormRow>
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
            {g.voiceMode === "preset" && (
              <FormRow label="Voice" help="Choose the preset speaker. Play a sample to hear the shared test script and view its real waveform.">
                <VoicePicker generation={g} ready={Boolean(ready)} />
              </FormRow>
            )}
            <InspectorPopover label="Advanced settings" help="Optional sampling controls. Blank values use the model defaults." disabled={g.generating}>
              {(
                [
                  ["temperature", "Temperature", 0.1, 2],
                  ["topP", "Top-p", 0.1, 1],
                  ["repetitionPenalty", "Repetition penalty", 1, 2],
                ] as const
              ).map(([field, label, min, max]) => (
                <FormRow key={field} label={label} help={field === "temperature" ? "Controls generation randomness. Higher values allow more variation; leave blank for the model default." : field === "topP" ? "Controls how broadly the model samples possible speech tokens. Leave blank for the model default." : "Discourages repeated speech tokens. Leave blank for the model default."}>
                  <Input
                    type="number"
                    min={min}
                    max={max}
                    step={0.05}
                    placeholder="Model default"
                    value={o[field] ?? ""}
                    onChange={(event) =>
                      g.update({
                        [field]:
                          event.target.value === ""
                            ? null
                            : Number(event.target.value),
                      })
                    }
                  />
                </FormRow>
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
        <Button className="audio-generation-compare" variant="outline" disabled={g.generating} onClick={() => { preview.audioRef.current?.pause(); void g.openComparison(); }}>Compare audio…</Button>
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
              <AudioPreview
                startInput={null}
                transcription={transcription}
                audioTools={preview}
                showCaptions={false}
                showOutputRange={false}
              />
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
                      <PromptNote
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
                        {o.model === "qwen_06" && (
                          <small>
                            Instructions require 1.7B CustomVoice.
                            <Button
                              type="button"
                              variant="link"
                              onClick={() => {
                                g.update({ model: "qwen_17" });
                                onSettings("qwen_17");
                              }}
                            >
                              Set up instruction support
                            </Button>
                          </small>
                        )}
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
      <LogPanel transcription={transcription} lines={log} />
      <AudioComparisonDialog generation={g} onSettings={onSettings} />
    </section>
  );
}
