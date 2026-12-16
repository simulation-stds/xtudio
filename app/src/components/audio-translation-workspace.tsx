import { ContextMenu, Popover } from "radix-ui";
import type { LogEntry } from "@/lib/job-log";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, FolderOpen, Languages, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormRow, PrimaryButton, SecondaryButton, SelectControl, SwitchRow } from "@/components/app-controls";
import { AudioPlaybackSpeed } from "@/components/audio-playback-preferences";
import { AudioStemTracks } from "@/components/previews/audio-stem-tracks";
import { DubSourcePreview } from "@/components/previews/dub-source-preview";
import { AudioPlaybackRing } from "@/components/previews/audio-playback-ring";
import { AudioTaskBar } from "@/components/audio-task-bar";
import { GenerativePromptBox, ModelPicker } from "@/components/generative-controls";
import { DubRetranslatePopover } from "@/components/dub-retranslate-popover";
import { DubCorrectionMatchControls, useDubTranscriptCorrection } from "@/components/dub-transcript-correction";
import { DubTranscriptFind, useDubTranscriptFind } from "@/components/dub-transcript-find";
import { DubbingHistory } from "@/components/dubbing-history";
import { voicePreset } from "@/lib/preset-voices";
import { LogPanel } from "@/components/log-panel";
import { ReferencePreview, VoiceChoicePicker } from "@/components/audio-generation-workspace";
import { SidebarAlert } from "@/components/sidebar-alert";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import { dubEngines, dubLanguageName, dubLanguages, dubPresets, MAX_DUB_SPEAKERS, customPronunciations, unexpectedScriptMatches, mentionCount, pronunciationCue,
  pronunciationPattern, type DubCue, type DubLanguage, type DubName, type Engine, type useAudioTranslation } from "@/hooks/use-audio-translation";
import type { Transcription } from "@/hooks/use-transcription";
import { fileName, formatTimecode } from "@/lib/media-utils";

type Dubbing = ReturnType<typeof useAudioTranslation>;
const voiceGroups = [{ label: "Preset voices", voices: dubPresets.map(voicePreset) }];

const reviewSteps = ["Choose voices", "Review transcript", "Review pronunciations", "Render dub"];
const deviceLabels = {
  separation: "Dialogue separation", transcription: "Transcription",
  speakers: "Speaker detection", translation: "Translation",
} as const;

function DubStepper({ dub, blocked }: { dub: Dubbing; blocked: boolean }) {
  const [revisitingNames, setRevisitingNames] = useState(false);
  const canReviewNames = dub.voicesConfirmed && dub.approved && !dub.needsTranslation;
  const current = dub.tab === "voices" ? 0 : dub.tab === "transcript" ? 1 : dub.ready && !revisitingNames ? 3 : 2;
  const available = [true, dub.voicesConfirmed && !dub.needsTranslation, canReviewNames, dub.ready];
  useEffect(() => {
    if (!dub.ready || dub.tab !== "pronunciations") setRevisitingNames(false);
  }, [dub.ready, dub.tab]);

  return <header className="dub-step-heading">
    <nav aria-label="Dubbing steps">
      {reviewSteps.map((label, index) => {
        const done = index < current;
        return <Button key={label} type="button" variant="ghost" title={label}
          aria-label={`Step ${index + 1} of 4: ${label}${done ? ", completed" : ""}`}
          aria-current={index === current ? "step" : undefined} data-done={done || undefined}
          disabled={blocked || !available[index]} onClick={() => {
            setRevisitingNames(index === 2 && dub.ready);
            dub.setTab(index === 0 ? "voices" : index === 1 ? "transcript" : "pronunciations");
          }}>
          <span>{done ? <Check aria-hidden="true" /> : index + 1}</span>
          {["Voices", "Transcript", "Names", "Render"][index]}
        </Button>;
      })}
    </nav>
    <h2>{reviewSteps[current]}</h2>
  </header>;
}

function speakerLabel(id: string) {
  return id ? `Speaker ${id.replace("speaker-", "")}` : "Unassigned speaker";
}

function scrollToPassage(pane: HTMLElement, target: HTMLElement) {
  const view = pane.getBoundingClientRect();
  const passage = target.getBoundingClientRect();
  pane.scrollTop += passage.top - view.top - Math.max(0, (pane.clientHeight - passage.height) / 2);
}

function flashPassage(target: HTMLElement, shape: "card" | "line") {
  const pulse = shape === "card"
    ? { boxShadow: "inset 0 0 0 1px var(--app-accent)", backgroundColor: "color-mix(in srgb, var(--app-accent) 15%, transparent)" }
    : { boxShadow: "inset 0 -1px var(--app-accent)" };
  target.getAnimations().find(animation => animation.id === "dub-navigation")?.cancel();
  const hold = 500;
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? hold : 1500;
  const animation = target.animate([{ ...pulse, offset: 0 }, { ...pulse, offset: hold / duration }, { offset: 1 }],
    { duration });
  animation.id = "dub-navigation";
}

function markPronunciations(text: string, pattern: RegExp | undefined, renderText = (part: string, _offset: number): ReactNode => part) {
  if (!pattern) return renderText(text, 0);
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index!;
    parts.push(renderText(text.slice(end, start), end),
      <mark className="dub-flagged-word" key={start}>{renderText(match[0], start)}</mark>);
    end = start + match[0].length;
  }
  parts.push(renderText(text.slice(end), end));
  return parts;
}

type FlagSelection = { cue: DubCue; text: string; english: boolean; range: Range };

function matchingTerm(text: string, sentence: string) {
  const exact = pronunciationPattern([text])?.exec(sentence);
  if (exact) return exact[0];
  // Suggest only an unambiguous close spelling in the paired cue. Always let the user correct it.
  const key = text.toLowerCase();
  if (key.length < 5 || /\s/u.test(key)) return "";
  const matches = new Set((sentence.match(/[\p{L}\p{N}]+/gu) ?? []).filter(token => {
    const length = Math.max(token.length, key.length);
    const prefix = Math.max(4, Math.ceil(length * 0.7));
    return token.toLowerCase().slice(0, prefix) === key.slice(0, prefix);
  }));
  return matches.size === 1 ? [...matches][0] : "";
}

function FlagPopover({ selection, dub, close, onFlag }: {
  selection: FlagSelection; dub: Dubbing; close: () => void; onFlag: (word: string) => void;
}) {
  const { cue, text, english, range } = selection;
  // Keep the paired translation visible even when the selection is in the first line.
  const anchor = useRef({
    getBoundingClientRect() {
      const rect = range.getBoundingClientRect();
      const bubble = range.startContainer.parentElement?.closest(".dub-transcript-message");
      const bounds = bubble?.getBoundingClientRect();
      return bounds ? new DOMRect(bounds.left, rect.top, bounds.width, rect.height) : rect;
    },
  });
  const [paired, setPaired] = useState(() => matchingTerm(text, english ? cue.translation : cue.source));
  const term = english ? paired.trim() : text;
  const original = english ? text : paired.trim();
  const valid = term && mentionCount(term, [cue]) > 0;
  const count = valid ? mentionCount(term, dub.cues) : 0;
  const language = dubLanguageName(dub.translatedLanguage);
  const disabled = !valid || dub.work.running || dub.needsTranslation;
  return <Popover.Root open onOpenChange={open => { if (!open) close(); }}>
    <Popover.Anchor virtualRef={anchor} />
    <Popover.Portal>
      <Popover.Content className="inspector-popover dub-flag-popover" side="right" sideOffset={8}
        collisionPadding={16} aria-label="Flag pronunciation" onCloseAutoFocus={event => event.preventDefault()}>
        <header className="inspector-popover-heading">
          <h3>Flag pronunciation</h3>
          <Popover.Close asChild><Button type="button" size="icon" variant="ghost" aria-label="Close flag pronunciation">
            <X aria-hidden="true" />
          </Button></Popover.Close>
        </header>
        <form className="inspector-popover-fields" onSubmit={event => {
          event.preventDefault();
          if (disabled) return;
          dub.flagName(cue, term, original);
          onFlag(term);
          close();
        }}>
          <div className="form-row"><span className="setting-label">{english ? "English" : language}</span>
            <strong>{text}</strong></div>
          <FormRow label={english ? language + " word or phrase" : "Original name (optional)"}>
            <Input autoFocus maxLength={100} value={paired} onChange={event => setPaired(event.target.value)}
              placeholder={english ? "Match the translation" : "English spelling"} />
          </FormRow>
          <small role="status">{valid ? `Applies to ${count} ${count === 1 ? "mention" : "mentions"}. Review in Names.` :
            `Enter the matching text from the ${language} line.`}</small>
          <PrimaryButton type="submit" disabled={disabled}>Flag for review</PrimaryButton>
        </form>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

function OriginalPlayer({ dub, cue, word, active, onActivate }: {
  dub: Dubbing; cue: DubCue; word: string; active: boolean; onActivate: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState("");
  useEffect(() => {
    if (!dub.prepared || !ref.current) return;
    let cancelled = false;
    setPath("");
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void dub.originalPreview(cue).then(path => { if (!cancelled) setPath(path); },
        error => { if (!cancelled) dub.previewFailed(error); });
    });
    observer.observe(ref.current);
    return () => { cancelled = true; observer.disconnect(); };
  }, [dub.prepared, cue.start, cue.end]);
  const label = `original audio for ${word}`;
  return <div ref={ref} className="dub-original-player">
    {path ? <ReferencePreview ring path={path} label={label} active={active} onActivate={onActivate} onError={dub.previewFailed} /> :
      <AudioPlaybackRing disabled label={label} />}
  </div>;
}

function PronunciationCard({ dub, item, expanded, onExpand, player, setPlayer }: {
  dub: Dubbing; item: DubName; expanded: boolean; onExpand: () => void;
  player: string; setPlayer: (id: string) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [reading, setReading] = useState("");
  const [requested, setRequested] = useState("");
  useEffect(() => { if (!expanded) setRequested(""); }, [expanded]);
  const count = mentionCount(item.word, dub.cues);
  const original = pronunciationCue(item, dub.cues);
  const voice = original ? dub.voices[original.speaker] : undefined;
  const language = dubLanguageName(dub.translatedLanguage);
  const alternatives = [
    ...item.readings.map((value, i) => ({ value,
      label: item.manual && value === item.sourceWord ? "Original name" : ["Source-like", `${language}-friendly`, "Alternate"][i] })),
    ...customPronunciations(item).filter(value => !item.readings.includes(value))
      .map(value => ({ value, label: "Custom" })),
  ].filter(row => row.value !== item.word);
  const rows = [...alternatives, {
    value: item.word,
    label: item.manual ? "Translated spelling" : "Original spelling",
  }];
  const auditionKey = (text: string) => JSON.stringify([item.word, original?.id, voice?.preset, dub.engine, dub.translatedLanguage, text]);
  function audition(text: string, customReading = false) {
    if (!original) return;
    const key = auditionKey(text) + (customReading ? ":custom" : "");
    setRequested(key);
    setPlayer(key);
    void dub.playReading(item, original, text, key);
  }
  function readingPlayer(text: string, customReading = false) {
    const key = auditionKey(text) + (customReading ? ":custom" : "");
    if (requested === key && dub.audition?.key === key) {
      return <ReferencePreview key={dub.audition.id} audioBytes={dub.audition.bytes} ring path={dub.audition.path} label={text}
        autoPlay active={player === key} onActivate={() => setPlayer(key)} onError={dub.previewFailed} />;
    }
    const waiting = original && dub.preparingPronunciations && !dub.isPronunciationPrepared(item, original, text);
    return <AudioPlaybackRing label={text || "custom pronunciation"}
      disabled={!original || !text || waiting || (dub.work.running && !dub.preparingPronunciations)}
      onClick={() => audition(text, customReading)} />;
  }
  const editingBlocked = dub.work.running && !dub.preparingPronunciations;
  return <article className="subtitle-cue dub-pronunciation-card">
    <div className="dub-pronunciation-heading">
      {original && <OriginalPlayer dub={dub} cue={original} word={item.word} active={player === `source:${item.word}`} onActivate={() => setPlayer(`source:${item.word}`)} />}
      <button type="button" className="subtitle-cue-summary" aria-expanded={expanded} onClick={onExpand}>
        <span><strong>{item.word}</strong>
          {item.selected !== null && <small className="dub-selected-reading">
            <Check aria-hidden="true" />
            <span className="sr-only">Selected pronunciation:</span>
            <span>{item.selected}</span>
          </small>}
          <small>{count} {count === 1 ? "mention" : "mentions"} · {alternatives.length} {alternatives.length === 1 ? "variation" : "variations"}</small></span>
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
    {expanded && <div className="dub-readings">
      <small>{voice ? `Preview · ${voice.preset.replace(/_/g, " ")}` : "Preview"}</small>
      {rows.map(row => <div key={row.value} className="dub-reading" data-selected={item.selected === row.value || undefined}>
        <div className="dub-reading-option">
          {readingPlayer(row.value)}
          <span>{row.label}<small>{row.value}</small></span>
          <Button type="button" variant="ghost" disabled={editingBlocked} aria-pressed={item.selected === row.value} onClick={() => dub.useReading(item.word, row.value)}>Use</Button>
        </div>
      </div>)}
      {custom ? <div className="dub-custom-reading">
        <header>
          <label htmlFor="dub-spoken-spelling" className="setting-label">Spoken spelling</label>
          <Button type="button" size="icon-xs" variant="ghost" aria-label="Close custom spelling"
            onClick={() => { setCustom(false); setRequested(""); }}><X aria-hidden="true" /></Button>
        </header>
        <Input id="dub-spoken-spelling" maxLength={100} value={reading} disabled={editingBlocked}
          onChange={event => { setReading(event.currentTarget.value); setRequested(""); }} />
        <div className="dub-custom-reading-actions">
          {readingPlayer(reading.trim(), true)}
          <PrimaryButton type="button" disabled={editingBlocked || !reading.trim()} onClick={() => {
            dub.useReading(item.word, reading.trim(), true);
            setCustom(false);
            setRequested("");
            setReading("");
          }}>Use this</PrimaryButton>
        </div>
      </div> : <SecondaryButton type="button" disabled={editingBlocked} onClick={() => setCustom(true)}>Add custom…</SecondaryButton>}
    </div>}
  </article>;
}

export function AudioTranslationWorkspace({ dub, onSettings, transcription, log }: {
  dub: Dubbing; onSettings: (model: string) => void; transcription: Transcription; log: LogEntry[];
}) {
  const [bilingual, setBilingual] = useState(false);
  const [retry, setRetry] = useState<{ cues: DubCue[]; anchor: HTMLElement }>();
  const contextAnchor = useRef<HTMLElement | null>(null);
  const retryDestination = useRef<{ cues: DubCue[]; anchor: HTMLElement } | undefined>(undefined);
  const [flag, setFlag] = useState<FlagSelection>();
  const [contextCue, setContextCue] = useState<DubCue>();
  const [selection, setSelection] = useState<FlagSelection>();
  const keepDestinationFocus = useRef(false);
  const transcriptDestination = useRef<DubCue | undefined>(undefined);
  const chat = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const [transcriptJump, setTranscriptJump] = useState<{ cueId: string }>();
  const [followPlayback, setFollowPlayback] = useState(false);
  const lastPosition = useRef<{ path: string; time: number } | undefined>(undefined);
  const lastFollowed = useRef<string | undefined>(undefined);
  const [activeCue, setActiveCue] = useState("");
  const [activeName, setActiveName] = useState("");
  const [player, setPlayer] = useState("");
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const { dropTarget, dragging } = useNativeMediaDrop<HTMLDivElement>(paths => {
    if (paths[0]) dub.select(paths[0]);
  }, dub.work.running || Boolean(dub.setupStep) || dub.review);
  const blocked = dub.work.running || Boolean(dub.setupStep);
  const reviewing = dub.review && dub.result;
  const [correctTranscript, setCorrectTranscript] = useState(false);
  const find = useDubTranscriptFind({ cues: dub.cues, enabled: !reviewing && dub.cues.length > 0, rulesEnabled: !correctTranscript,
    lookupDisabled: blocked || dub.needsTranslation, targetLanguage: dub.translatedLanguage, documentKey: dub.source ?? "",
    chat, apply: dub.replaceCueTranslations });
  const correcting = find.open && correctTranscript;
  const correction = useDubTranscriptCorrection({ dub, query: find.query, enabled: correcting,
    blocked: blocked || dub.needsTranslation, chat });
  const output = dub.result;
  useEffect(() => { if (!find.open) setCorrectTranscript(false); }, [find.open]);
  const names = reviewing ? reviewing.options.pronunciations : dub.names;
  const flaggedWords = useMemo(() => pronunciationPattern((names ?? []).map(name => name.word)), [names]);
  const turns = useMemo(() => {
    const groups: { id: string; speaker: string; cues: DubCue[] }[] = [];
    for (const cue of dub.cues) {
      const last = groups[groups.length - 1];
      if (last?.speaker === cue.speaker) {
        last.cues.push(cue);
      } else {
        groups.push({ id: cue.id, speaker: cue.speaker, cues: [cue] });
      }
    }
    return groups;
  }, [dub.cues]);
  const languageMismatches = useMemo(() => new Map(dub.cues.map(cue =>
    [cue.id, unexpectedScriptMatches(cue.source, cue.translation)])), [dub.cues]);

  function translatedPassage(cue: DubCue) {
    const matches = languageMismatches.get(cue.id);
    const renderRange = (start: number, end?: number) => markPronunciations(
      cue.translation.slice(start, end), flaggedWords,
      (text, offset) => find.highlight(text, cue.id, "translation", start + offset),
    );
    if (!matches?.length) return renderRange(0);
    const parts: ReactNode[] = [];
    let end = 0;
    for (const match of matches) {
      parts.push(renderRange(end, match.index),
        <button key={match.index} type="button" className="dub-language-warning"
          title="Possible language mismatch. Retranslate this line."
          aria-label={`Retranslate possible language mismatch: ${match[0]}`}
          disabled={blocked || dub.needsTranslation || correcting}
          onClick={event => setRetry({ cues: [cue], anchor: event.currentTarget })}>
          {find.highlight(match[0], cue.id, "translation", match.index)}
        </button>);
      end = match.index + match[0].length;
    }
    parts.push(renderRange(end));
    return parts;
  }
  const tracks = useMemo(() => output ? [
    { label: "Original", path: output.options.sourcePath },
    { label: `${dubLanguageName(output.options.targetLanguage)} dub`, path: output.outputPath },
  ] : [], [output]);
  const renderedTimes = new Map(output && dub.resultIsCurrent ? output.timing.cues.map(cue => [cue.id, cue]) : []);
  const speakerIds = Object.keys(dub.voices);
  const mentions = useMemo(() => dub.names.reduce((count, item) => count + mentionCount(item.word, dub.cues), 0), [dub.names, dub.cues]);
  const voiceOptions = speakerIds
    .map(value => ({ value, label: speakerLabel(value) }));
  const availableVoiceOptions = voiceOptions.length < MAX_DUB_SPEAKERS
    ? [...voiceOptions, { value: "new", label: "Add speaker…" }] : voiceOptions;
  const choosingVoices = !reviewing && dub.tab === "voices";
  const reviewResult = () => { dub.setTab("transcript"); dub.setReview(true); };
  function showInTranscript(cue: DubCue) {
    setActiveCue(cue.id);
    setTranscriptJump({ cueId: cue.id });
    dub.setTab("transcript");
  }

  useEffect(() => {
    const pane = transcript.current;
    if (!transcriptJump || !pane) return;
    const row = pane.querySelector<HTMLButtonElement>(
      `[data-transcript-cue="${CSS.escape(transcriptJump.cueId)}"] > button`);
    const card = row?.parentElement;
    if (row && card) {
      scrollToPassage(pane, card);
      row.focus({ preventScroll: true });
      flashPassage(card, "card");
    }
  }, [transcriptJump]);

  function showInChat(cue: DubCue, word?: string, highlight = true) {
    const pane = chat.current;
    const passage = pane?.querySelector<HTMLElement>(
      `[data-dub-translation="${CSS.escape(cue.id)}"]`);
    if (!pane || !passage) return;
    const mention = word && [...passage.querySelectorAll("mark")].find(mark =>
      mark.textContent?.toLowerCase() === word.toLowerCase());
    scrollToPassage(pane, mention || passage);
    if (highlight) flashPassage(passage, "line");
  }

  const sourcePath = dub.prepared?.originalPath;
  useEffect(() => {
    lastFollowed.current = undefined;
    lastPosition.current = undefined;
  }, [sourcePath, reviewing]);
  function followSourceTime(time: number, seek: boolean) {
    // Use the source timestamps even when the rendered dub has different pacing.
    let cue = dub.cues[0];
    for (const candidate of dub.cues) {
      if (candidate.start > time) break;
      cue = candidate;
    }
    if (!cue || (!seek && cue.id === lastFollowed.current)) return;
    lastFollowed.current = cue.id;
    showInChat(cue, undefined, false);
  }
  function updateSourcePosition(time: number, seek: boolean) {
    if (!sourcePath) return;
    lastPosition.current = { path: sourcePath, time };
    if (followPlayback && !find.open) followSourceTime(time, seek);
  }
  function toggleFollowPlayback(checked: boolean) {
    setFollowPlayback(checked);
    lastFollowed.current = undefined;
    if (checked && sourcePath) {
      const current = lastPosition.current;
      followSourceTime(current?.path === sourcePath ? current.time : 0, true);
    }
  }
  const cleanNotice = dub.notice;
  const noticeActions = cleanNotice && (cleanNotice.model || cleanNotice.retry || cleanNotice.continueWithOneVoice) ? <>
    {cleanNotice.continueWithOneVoice && <SecondaryButton onClick={cleanNotice.continueWithOneVoice}>Continue with one voice</SecondaryButton>}
    {cleanNotice.model && cleanNotice.retry && <SecondaryButton onClick={cleanNotice.retry}>Try again</SecondaryButton>}
    {cleanNotice.model ? <PrimaryButton onClick={() => onSettings(cleanNotice.model!)}>{cleanNotice.model === "Translate audio" ? "Set up Translate audio" : "Set up model"}</PrimaryButton> :
      cleanNotice.retry && <PrimaryButton onClick={cleanNotice.retry}>Try again</PrimaryButton>}
  </> : undefined;
  const status = dub.setupStep ? <SidebarAlert severity="running" title="Setting up Translate audio">{dub.setupStep}</SidebarAlert> :
    dub.work.running ? <SidebarAlert severity="running" title={dub.work.active?.label ?? "Working on audio"}
      detail={fileName(dub.source)} progress={dub.work.active?.progress || undefined}
      actions={<SecondaryButton disabled={dub.work.active?.cancelling} onClick={() => dub.work.cancel()}>Cancel</SecondaryButton>}>
      {dub.work.active?.step === "Starting…" ? dub.work.step : dub.work.active?.step || dub.work.step}
    </SidebarAlert> : <>
      {dub.warning && <SidebarAlert severity="warning" title="Review source timing and speakers">{dub.warning}</SidebarAlert>}
      {cleanNotice && <SidebarAlert severity={cleanNotice.severity} title={cleanNotice.title} actions={noticeActions}>
        {cleanNotice.message}
      </SidebarAlert>}
    </>;
  return <section className="workspace audio-workspace audio-generation-workspace dub-workspace" aria-label="Translate audio">
    <WorkspaceInspector title="Translate audio" description="Transcribe English audio or video, review the translation, and dub it using a voice for each speaker."
      fileName={dub.outputName} fileExtension=".wav" fileNameLocked={blocked} onFileNameChange={dub.setOutputName} status={status}
      actions={reviewing ? <>
        <SecondaryButton onClick={() => void dub.exportResult(true)}>Export subtitles…</SecondaryButton>
        <PrimaryButton onClick={() => void dub.exportResult(false)}>Export dub</PrimaryButton>
      </> : <SecondaryButton disabled={blocked} onClick={() => void dub.openProject()}>Open project…</SecondaryButton>}>
      <FormRow label="Source language"><SelectControl disabled onChange={() => {}} value="en" options={[{ value: "en", label: "English" }]} /></FormRow>
      <FormRow label="Target language" help="Translate the transcript and generate the dub in this language.">
        <SelectControl value={dub.targetLanguage} options={dubLanguages} disabled={blocked}
          onChange={value => dub.changeTargetLanguage(value as DubLanguage)} />
      </FormRow>
      {turns.length > 0 && !reviewing && <SwitchRow checked={bilingual || correcting} onCheckedChange={setBilingual}
        disabled={correcting}
        help="Show English above each translation. Select a word in either language and right-click to flag its pronunciation.">Show original text</SwitchRow>}
      {sourcePath && turns.length > 0 && !reviewing && <SwitchRow checked={followPlayback} onCheckedChange={toggleFollowPlayback}
        help="Scroll the conversation to the matching passage during source playback and when you seek.">Follow audio</SwitchRow>}
      {Object.values(dub.sourceDevices).some(Boolean) && <section className="dub-devices" aria-label="Processing devices">
        <h3>Devices</h3>
        <dl aria-live="polite">
          {(Object.keys(deviceLabels) as Array<keyof typeof deviceLabels>).map(key => dub.sourceDevices[key] &&
            <div key={key}><dt>{deviceLabels[key]}</dt><dd>{dub.sourceDevices[key]}</dd></div>)}
        </dl>
      </section>}
      {reviewing && <FormRow label="Dub engine">
        <SelectControl disabled onChange={() => {}} value={reviewing.options.engine} options={dubEngines} />
      </FormRow>}
    </WorkspaceInspector>
    <div className="media-workspace-main">
      {dub.source && <AudioTaskBar path={output?.outputPath || dub.source}
        name={!output && dub.draftId ? dub.outputName : undefined}
        metadata={output ? `${dubLanguageName(output.options.targetLanguage)} · ${Object.keys(output.options.voices).length} voice(s) · WAV` :
          `${dubLanguageName(dub.targetLanguage)} · Draft`}
        disabled={blocked} onNew={dub.reset}
        onBack={reviewing ? () => dub.setReview(false) : undefined}
        onReview={dub.resultIsCurrent ? reviewResult : undefined} />}
      {reviewing ?
        <div className="preview-stack audio-preview-stack">
          <AudioStemTracks key={reviewing.projectPath} outputs={tracks} label="Original and dubbed audio"
            insetWaveforms speed={speed} onSpeedChange={setSpeed} loopPlayback={loop} onPreviewError={dub.previewFailed}
            renderSettings={onSpeedChange => <><AudioPlaybackSpeed value={speed} onChange={onSpeedChange} />
              <SwitchRow checked={loop} onCheckedChange={setLoop}>Loop playback</SwitchRow></>} />
        </div>
      : <div className="audio-generation-stage" data-transcript={turns.length > 0 || undefined}>
        <div className="audio-generation-composer" ref={dropTarget} data-dragging={dragging || undefined}>
          {find.open && <DubTranscriptFind find={find} target={dubLanguageName(dub.translatedLanguage)}
            replaceDisabled={blocked || dub.needsTranslation} correction={correcting ? correction : undefined} onCorrect={checked => {
              setCorrectTranscript(checked);
              if (checked) setBilingual(true);
            }} />}
          {(correcting ? correction.previewing : find.previewing) && <header className="dub-find-preview">
            <h2>{correcting ? "Preview corrections" : "Preview replacements"}</h2>
            {!correcting && <small>{dubLanguageName(dub.translatedLanguage)} after replacement</small>}
          </header>}
          {turns.length > 0 && <section ref={chat} className="dub-transcript-conversation" aria-label="Translated transcript" tabIndex={0}>
            <ContextMenu.Root>
            <ContextMenu.Trigger asChild disabled={blocked || dub.needsTranslation || find.previewing || correcting}>
            <ol onContextMenu={event => {
              const span = (event.target as Element).closest<HTMLElement>("[data-dub-cue]");
              const cue = dub.cues.find(entry => entry.id === span?.dataset.dubCue);
              if (!span || !cue) {
                event.preventDefault();
                return;
              }
              keepDestinationFocus.current = false;
              transcriptDestination.current = undefined;
              retryDestination.current = undefined;
              contextAnchor.current = span;
              setContextCue(cue);
              const selected = window.getSelection();
              const text = selected?.toString().trim().replace(/^[“‘"«(]+|[.,;:!?»”’")]+$/gu, "");
              if (selected && text && text.length <= 100 &&
                  span.contains(selected.anchorNode) && span.contains(selected.focusNode)) {
                setSelection({
                  cue, text, english: Boolean(span.closest(".dub-original-text")),
                  range: selected.getRangeAt(0).cloneRange(),
                });
              } else {
                setSelection(undefined);
              }
            }}>
              {turns.map(turn => {
                const voice = dub.voices[turn.speaker]?.preset;
                const isReply = speakerIds.length === 2 && turn.speaker === speakerIds[1];
                const showOriginal = correcting || bilingual || turn.cues.some(cue => find.showSource(cue.id));
                const correctionCue = correcting ? turn.cues.find(cue => cue.id === correction.active?.cueId) : undefined;
                return <li key={turn.id} className="dub-transcript-message" data-reply={isReply || undefined}>
                  <header className="dub-turn-header">
                    <small>{speakerLabel(turn.speaker)}{voice ? ` · ${voice}` : ""}</small>
                    <Button type="button" size="icon-xs" variant="ghost" disabled={blocked || dub.needsTranslation || correcting}
                      aria-label={`Retranslate ${speakerLabel(turn.speaker)} at ${formatTimecode(turn.cues[0].start)}`}
                      title="Retranslate speaker turn" onClick={event => setRetry({ cues: turn.cues, anchor: event.currentTarget })}>
                      <Languages aria-hidden="true" />
                    </Button>
                  </header>
                  {showOriginal && <p className="dub-original-text" lang="en"><small>English</small>
                    {turn.cues.map((cue, index) => <Fragment key={cue.id}>
                      {index > 0 && " "}<span data-dub-cue={cue.id}>
                        {correcting ? correction.originalPassage(cue) : find.highlight(cue.source, cue.id, "source")}
                      </span>
                    </Fragment>)}</p>}
                  <p lang={dub.translatedLanguage}>{showOriginal && <small>{dubLanguageName(dub.translatedLanguage)}</small>}
                  {turn.cues.map((cue, index) => <Fragment key={cue.id}>
                    {index > 0 && " "}<span data-dub-cue={cue.id} data-dub-translation={cue.id}>
                      {find.preview(cue.id) ?? translatedPassage(cue)}
                      {correcting && correction.translationPreview(cue)}
                    </span>
                  </Fragment>)}</p>
                  {correctionCue && <DubCorrectionMatchControls correction={correction} cue={correctionCue}
                    player={<OriginalPlayer dub={dub} cue={correctionCue} word={formatTimecode(correctionCue.start)}
                      active={player === `correction:${correctionCue.id}`} onActivate={() => setPlayer(`correction:${correctionCue.id}`)} />} />}
                </li>;
              })}
            </ol>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className="audio-import-menu" aria-label="Transcript selection"
                onCloseAutoFocus={event => {
                  const destination = transcriptDestination.current;
                  const retranslate = retryDestination.current;
                  if (destination || retranslate || keepDestinationFocus.current) event.preventDefault();
                  if (retranslate) {
                    retryDestination.current = undefined;
                    setRetry(retranslate);
                  }
                  if (destination) {
                    transcriptDestination.current = undefined;
                    showInTranscript(destination);
                  }
                }}>
                <ContextMenu.Item disabled={!contextCue || !dub.voicesConfirmed}
                  onSelect={() => { transcriptDestination.current = contextCue; }}>Show in transcript</ContextMenu.Item>
                <ContextMenu.Item disabled={!contextCue} onSelect={() => {
                  if (contextCue && contextAnchor.current) {
                    retryDestination.current = { cues: [contextCue], anchor: contextAnchor.current };
                  }
                }}>Retranslate</ContextMenu.Item>
                {selection && <>
                  <ContextMenu.Item onSelect={() => {
                    keepDestinationFocus.current = true;
                    setFlag(selection);
                  }}>Flag pronunciation…</ContextMenu.Item>
                  <ContextMenu.Item onSelect={() => void navigator.clipboard.writeText(selection.text)}>Copy</ContextMenu.Item>
                </>}
              </ContextMenu.Content>
            </ContextMenu.Portal>
            </ContextMenu.Root>
            {retry && <DubRetranslatePopover dub={dub} {...retry} close={() => setRetry(undefined)} onSettings={onSettings} />}
            {flag && <FlagPopover selection={flag} dub={dub} close={() => setFlag(undefined)} onFlag={setActiveName} />}
          </section>}
          {!find.open && <GenerativePromptBox prompt="" allowEmptyPrompt
            promptContent={turns.length ? null : <p className="dub-composer-placeholder">Drop audio or video here, or browse to choose a file…</p>}
            submitTitle={dub.needsTranslation ? `Translate to ${dubLanguageName(dub.targetLanguage)}` : "Process source"}
            hideSubmit={dub.cues.length > 0 && !dub.needsTranslation}
            submitText={dub.needsTranslation ? "Translate" : "Process"}
            isRunning={false} disabled={blocked || !dub.source} onPromptChange={() => {}}
            onSubmit={() => { void (dub.needsTranslation ? dub.retranslate() : dub.process()); }}
            onCancel={dub.work.cancel}
            modelPicker={<ModelPicker value={dub.engine} options={dubEngines} disabled={blocked} onChange={value => dub.setEngine(value as Engine)} />}
            utilities={<Button type="button" size="icon" variant="ghost" disabled={blocked} aria-label="Choose source audio or video"
              onClick={() => void dub.choose()}><FolderOpen /></Button>} />}
          {dub.prepared && <DubSourcePreview key={dub.prepared.originalPath} path={dub.prepared.originalPath}
            name={fileName(dub.source)} duration={dub.prepared.duration}
            active={player === "main"} onActivate={() => setPlayer("main")}
            onPosition={updateSourcePosition} onError={dub.previewFailed} />}
          {!dub.prepared &&
            dub.source && <p className="audio-source-empty">Source: {fileName(dub.source)}</p>}
        </div>
      </div>}
    </div>
    {!reviewing && dub.cues.length ? <aside className="subtitle-editor dub-review-sidebar" aria-label="Dub review">
      <DubStepper dub={dub} blocked={blocked && !dub.preparingPronunciations} />
      {choosingVoices && <section className="dub-voice-step" aria-label="Choose voices">
        <div className="dub-voice-step-fields">
          {speakerIds.map(id => <FormRow key={id} label={`${speakerLabel(id)} voice`}
            help={`Choose a voice for this speaker. Samples play in ${dubLanguageName(dub.targetLanguage)}.`}>
            <VoiceChoicePicker label={`${speakerLabel(id)} voice`} value={dub.voices[id].preset} groups={voiceGroups}
              disabled={blocked} sampleModel={`qwen_06:${dub.targetLanguage}`} previewVoice={dub.previewVoice}
              onSamplePlay={() => setPlayer("")} onSelect={preset => dub.selectVoice(id, preset)} />
          </FormRow>)}
        </div>
        <footer className="voice-transcript-footer">
          <PrimaryButton type="button" disabled={blocked || !speakerIds.length || dub.needsTranslation} onClick={dub.confirmVoices}>
            Continue to transcript
          </PrimaryButton>
        </footer>
      </section>}
      {dub.tab === "transcript" && <section className="dub-review-body" aria-label="Transcript">
        <p className="voice-transcript-help">{`${dubLanguageName(dub.translatedLanguage)} · ${speakerIds.length} ${speakerIds.length === 1 ? "speaker" : "speakers"}`}</p>
        {!dub.approved && <p className="voice-transcript-help">{dub.needsTranslation ?
          `Translate to ${dubLanguageName(dub.targetLanguage)} to review the new transcript.` : dub.cues.some(cue => !cue.speaker) ?
          "Assign a speaker to each unassigned line before approving." : "Review and approve the transcript before dubbing."}</p>}
        <div ref={transcript} className="subtitle-cues">{dub.cues.map(cue => {
          const expanded = activeCue === cue.id && !dub.needsTranslation;
          const timing = renderedTimes.get(cue.id) ?? cue;
          const speaker = dub.voices[cue.speaker]?.preset ?? speakerLabel(cue.speaker);
          const summary = <span><small><UserRound aria-hidden="true" />{speaker}</small>
            <span>{markPronunciations(cue.translation, flaggedWords)}</span><code>{formatTimecode(timing.start)} – {formatTimecode(timing.end)}</code></span>;
          return <article className="subtitle-cue" key={cue.id} data-transcript-cue={cue.id}>
            <button type="button" className="subtitle-cue-summary" aria-expanded={expanded} disabled={dub.needsTranslation} onClick={() => {
              setActiveCue(expanded ? "" : cue.id);
              if (!expanded) showInChat(cue);
            }}>
              {summary}<ChevronDown aria-hidden="true" />
            </button>
            {expanded && <div className="subtitle-cue-editor">
              <small className="dub-source-text">{cue.source}</small>
              <textarea aria-label="Translated cue" value={cue.translation} rows={3} maxLength={800} disabled={blocked}
                onChange={event => dub.editCue(cue.id, { translation: event.currentTarget.value })} />
              <FormRow label="Speaker"><SelectControl disabled={blocked} value={cue.speaker} options={cue.speaker ?
                availableVoiceOptions : [{ value: "", label: "Unassigned speaker", disabled: true }, ...availableVoiceOptions]}
                onChange={value => {
                  if (value === "new") dub.editCue(cue.id, { speaker: `speaker-${Math.max(0, ...speakerIds.map(id => Number(id.split("-").pop()) || 0)) + 1}` });
                  else dub.editCue(cue.id, { speaker: value });
                }} /></FormRow>
            </div>}
          </article>;
        })}</div>
        <footer className="voice-transcript-footer">
          <PrimaryButton disabled={blocked || !dub.transcriptReady} onClick={() => { setActiveCue(""); void dub.approve(); }}>
            {dub.approved ? "Continue to pronunciations" : "Approve transcript"}
          </PrimaryButton>
        </footer>
      </section>}
      {dub.tab === "pronunciations" && <section className="dub-review-body" aria-label="Pronunciations">
        <p className="voice-transcript-help">{dub.names.length ? `${dub.names.length} ${dub.names.length === 1 ? "name" : "names"} flagged · ${mentions} ${mentions === 1 ? "mention" : "mentions"}` : "No names flagged."}</p>
        <div className="subtitle-cues">
          {dub.names.map(item => <PronunciationCard key={item.word} dub={dub} item={item}
            expanded={activeName === item.word} onExpand={() => {
              const opening = activeName !== item.word;
              setActiveName(opening ? item.word : "");
              const cue = opening ? pronunciationCue(item, dub.cues) : undefined;
              if (cue) showInChat(cue, item.word);
            }} player={player} setPlayer={setPlayer} />)}
        </div>
        {dub.ready && !dub.resultIsCurrent ? <footer className="voice-transcript-footer">
          <PrimaryButton type="button" disabled={blocked || !dub.source || !dub.prepared} title={dub.result ? "Update affected lines" : undefined}
            onClick={() => void dub.render()}>
            Render dub
          </PrimaryButton>
        </footer> : dub.names.some(name => name.selected === null) && <footer className="voice-transcript-footer">
          <SecondaryButton disabled={blocked && !dub.preparingPronunciations} onClick={dub.useSuggestions}>Use suggestions</SecondaryButton>
        </footer>}
      </section>}
    </aside> : <DubbingHistory dub={dub} blocked={blocked} />}
    <LogPanel transcription={transcription} lines={log} />
  </section>;
}
