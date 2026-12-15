import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FolderOpen, Play, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormRow, PrimaryButton, SecondaryButton, SelectControl, SwitchRow } from "@/components/app-controls";
import { AudioPlaybackSpeed } from "@/components/audio-playback-preferences";
import { AudioStemTracks } from "@/components/previews/audio-stem-tracks";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { GenerativePromptBox, ModelPicker } from "@/components/generative-controls";
import { DubbingHistory } from "@/components/dubbing-history";
import { voicePreset } from "@/lib/preset-voices";
import { LogPanel } from "@/components/log-panel";
import { ReferencePreview, VoiceChoicePicker } from "@/components/audio-generation-workspace";
import { SidebarAlert } from "@/components/sidebar-alert";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import { dubEngines, dubLanguageName, dubLanguages, dubPresets, MAX_DUB_SPEAKERS, mentionCount, pronunciationCue,
  pronunciationPattern, type DubCue, type DubLanguage, type DubName, type Engine, type useAudioTranslation } from "@/hooks/use-audio-translation";
import type { Transcription } from "@/hooks/use-transcription";
import { fileName, formatTimecode } from "@/lib/media-utils";

type Dubbing = ReturnType<typeof useAudioTranslation>;
const voiceGroups = [{ label: "Preset voices", voices: dubPresets.map(voicePreset) }];

function speakerLabel(id: string) {
  return id ? `Speaker ${id.replace("speaker-", "")}` : "Unassigned speaker";
}

function markPronunciations(text: string, pattern: RegExp | undefined) {
  if (!pattern) return text;
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index!;
    parts.push(text.slice(end, start), <mark className="dub-flagged-word" key={start}>{match[0]}</mark>);
    end = start + match[0].length;
  }
  parts.push(text.slice(end));
  return parts;
}

function OriginalPlayer({ dub, cue, active, onActivate }: {
  dub: Dubbing; cue: DubCue; active: boolean; onActivate: () => void;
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
  return <div ref={ref} className="dub-original-player">
    <div><span>Original</span><code>{formatTimecode(cue.start)}</code></div>
    {path ? <ReferencePreview compact path={path} label="Original" active={active} onActivate={onActivate} onError={dub.previewFailed} /> :
      <span className="dub-preview-loading" aria-label="Loading original audio" />}
  </div>;
}

function PronunciationCard({ dub, item, expanded, onExpand, player, setPlayer }: {
  dub: Dubbing; item: DubName; expanded: boolean; onExpand: () => void;
  player: string; setPlayer: (id: string) => void;
}) {
  const [previewEngine, setPreviewEngine] = useState<Engine>();
  const engine = previewEngine ?? dub.engine;
  const [custom, setCustom] = useState(false);
  const [reading, setReading] = useState("");
  const count = mentionCount(item.word, dub.cues);
  const original = pronunciationCue(item, dub.cues);
  const voice = original ? dub.voices[original.speaker] : undefined;
  const language = dubLanguageName(dub.translatedLanguage);
  const rows = item.readings.map((value, i) => ({ value, label: ["Source-like", `${language}-friendly`, "Alternate"][i] }));
  const auditionKey = (text: string) => JSON.stringify([item.word, original?.id, voice?.preset, engine, dub.translatedLanguage, text]);
  function audition(text: string) {
    if (!original) return;
    const key = auditionKey(text);
    setPlayer(key);
    void dub.playReading(item, original, text, engine, key);
  }
  function preview(text: string) {
    const key = auditionKey(text);
    return dub.audition?.key === key &&
      <ReferencePreview key={dub.audition.path} compact path={dub.audition.path} label={"Pronunciation"}
        autoPlay active={player === key} onActivate={() => setPlayer(key)} onError={dub.previewFailed} />;
  }
  return <article className="subtitle-cue dub-pronunciation-card">
    <button type="button" className="subtitle-cue-summary" aria-expanded={expanded} onClick={onExpand}>
      <span><strong>{item.word}</strong><small>{count} {count === 1 ? "mention" : "mentions"} · {rows.length} {rows.length === 1 ? "variation" : "variations"}</small></span>
      <ChevronDown aria-hidden="true" />
    </button>
    {original && <OriginalPlayer dub={dub} cue={original} active={player === `source:${item.word}`} onActivate={() => setPlayer(`source:${item.word}`)} />}
    {expanded && <div className="dub-readings">
      <label className="dub-preview-engine"><span>{voice ? `Preview · ${voice.preset.replace(/_/g, " ")}` : "Preview"}</span>
        <SelectControl value={engine} options={dubEngines} disabled={dub.work.running} onChange={value => setPreviewEngine(value as Engine)} />
      </label>
      {rows.map(row => <div key={row.value} className="dub-reading">
        <div className="dub-reading-option">
          <span>{row.label}<small>{row.value}</small></span>
          <Button type="button" variant="ghost" size="icon" disabled={dub.work.running} aria-label={`Play ${row.value}`} onClick={() => audition(row.value)}><Play /></Button>
          <Button type="button" variant="ghost" disabled={dub.work.running} aria-pressed={item.selected === row.value} onClick={() => dub.useReading(item.word, row.value)}>Use</Button>
        </div>
        {preview(row.value)}
      </div>)}
      <SecondaryButton type="button" disabled={dub.work.running} onClick={() => dub.useReading(item.word, item.word)}>Keep original spelling</SecondaryButton>
      {custom ? <div className="dub-custom-reading">
        <FormRow label="Spoken spelling"><Input maxLength={100} value={reading} disabled={dub.work.running}
          onChange={event => setReading(event.currentTarget.value)} /></FormRow>
        <div className="dub-custom-reading-actions">
          <SecondaryButton type="button" disabled={dub.work.running || !reading.trim()} onClick={() => audition(reading.trim())}>Play</SecondaryButton>
          <PrimaryButton type="button" disabled={dub.work.running || !reading.trim()} onClick={() => dub.useReading(item.word, reading.trim())}>Use this</PrimaryButton>
        </div>
        {preview(reading.trim())}
      </div> : <SecondaryButton type="button" disabled={dub.work.running} onClick={() => setCustom(true)}>Add custom…</SecondaryButton>}
      {item.selected !== null && <small>Selected {item.selected}</small>}
    </div>}
  </article>;
}

export function AudioTranslationWorkspace({ dub, onSettings, transcription, log }: {
  dub: Dubbing; onSettings: (model: string) => void; transcription: Transcription; log: string[];
}) {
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
  const output = dub.result;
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
  const tracks = useMemo(() => output ? [
    { label: "Original", path: output.options.sourcePath },
    { label: `${dubLanguageName(output.options.targetLanguage)} dub`, path: output.outputPath },
  ] : [], [output]);
  const displayedCues = reviewing ? reviewing.options.cues : dub.cues;
  const renderedTimes = new Map(reviewing ? reviewing.timing.cues.map(cue => [cue.id, cue]) : []);
  const speakerIds = Object.keys(dub.voices);
  const mentions = useMemo(() => dub.names.reduce((count, item) => count + mentionCount(item.word, dub.cues), 0), [dub.names, dub.cues]);
  const voiceOptions = speakerIds
    .map(value => ({ value, label: speakerLabel(value) }));
  const availableVoiceOptions = voiceOptions.length < MAX_DUB_SPEAKERS
    ? [...voiceOptions, { value: "new", label: "Add speaker…" }] : voiceOptions;
  const choosingVoices = !reviewing && dub.tab === "voices";
  const reviewResult = () => { dub.setTab("transcript"); dub.setReview(true); };
  const submit = !dub.cues.length ? () => void dub.process() : dub.needsTranslation ? () => void dub.retranslate() : dub.resultIsCurrent ? reviewResult : dub.ready ? () => void dub.render() : () => {
    dub.setTab(!dub.voicesConfirmed ? "voices" : dub.approved ? "pronunciations" : "transcript");
    if (dub.voicesConfirmed && !dub.approved) setActiveCue((dub.cues.find(cue => !cue.speaker) ?? dub.cues[0])?.id ?? "");
  };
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
      actions={reviewing ? <PrimaryButton onClick={() => void dub.exportResult(false)}>Export dub</PrimaryButton> : <>
        {dub.source && <SecondaryButton disabled={blocked} onClick={dub.reset}>New task</SecondaryButton>}
        <SecondaryButton disabled={blocked} onClick={() => void dub.openProject()}>Open project…</SecondaryButton>
      </>}>
      <FormRow label="Source language"><SelectControl disabled onChange={() => {}} value="en" options={[{ value: "en", label: "English" }]} /></FormRow>
      <FormRow label="Target language" help="Translate the transcript and generate the dub in this language.">
        <SelectControl value={dub.targetLanguage} options={dubLanguages} disabled={blocked}
          onChange={value => dub.changeTargetLanguage(value as DubLanguage)} />
      </FormRow>
      {Object.keys(dub.sourceDevices).length > 0 && <div className="settings-note" role="status" aria-label="Processing devices">
        {dub.sourceDevices.separation && <div>Dialogue separation · {dub.sourceDevices.separation}</div>}
        {dub.sourceDevices.transcription && <div>Transcription · {dub.sourceDevices.transcription}</div>}
        {dub.sourceDevices.speakers && <div>Speaker detection · {dub.sourceDevices.speakers}</div>}
        {dub.sourceDevices.translation && <div>Translation · {dub.sourceDevices.translation}</div>}
      </div>}
      {reviewing && <FormRow label="Dub engine">
        <SelectControl disabled onChange={() => {}} value={reviewing.options.engine} options={dubEngines} />
      </FormRow>}
      <DubbingHistory dub={dub} blocked={blocked} />
    </WorkspaceInspector>
    <div className="media-workspace-main">
      {reviewing ? <>
        <MediaSourceBar name={fileName(reviewing.outputPath)} metadata={`${dubLanguageName(reviewing.options.targetLanguage)} · ${Object.keys(reviewing.options.voices).length} voice(s) · WAV`} actions={<>
          <SecondaryButton onClick={dub.reset}>New task</SecondaryButton>
          <SecondaryButton onClick={() => { dub.setTab("pronunciations"); dub.setReview(false); }}>Edit pronunciations</SecondaryButton>
          <SecondaryButton onClick={() => dub.setReview(false)}>Back to tool</SecondaryButton>
        </>} />
        <div className="preview-stack audio-preview-stack">
          <AudioStemTracks key={reviewing.projectPath} outputs={tracks} label="Original and dubbed audio"
            insetWaveforms speed={speed} onSpeedChange={setSpeed} loopPlayback={loop} onPreviewError={dub.previewFailed}
            renderSettings={onSpeedChange => <><AudioPlaybackSpeed value={speed} onChange={onSpeedChange} />
              <SwitchRow checked={loop} onCheckedChange={setLoop}>Loop playback</SwitchRow></>} />
        </div>
      </> : <div className="audio-generation-stage" data-transcript={turns.length > 0 || undefined}>
        <div className="audio-generation-composer" ref={dropTarget} data-dragging={dragging || undefined}>
          {turns.length > 0 && <section className="dub-transcript-conversation" aria-label="Translated transcript" tabIndex={0}>
            <ol>
              {turns.map(turn => {
                const voice = dub.voices[turn.speaker]?.preset;
                const isReply = speakerIds.length === 2 && turn.speaker === speakerIds[1];
                return <li key={turn.id} className="dub-transcript-message" data-reply={isReply || undefined}>
                  <small>{speakerLabel(turn.speaker)}{voice ? ` · ${voice}` : ""}</small>
                  <p>{turn.cues.map((cue, index) => <Fragment key={cue.id}>
                    {index > 0 && " "}{markPronunciations(cue.translation, flaggedWords)}
                  </Fragment>)}</p>
                </li>;
              })}
            </ol>
          </section>}
          <GenerativePromptBox prompt="" allowEmptyPrompt
            promptContent={turns.length ? null : <p className="dub-composer-placeholder">Drop audio or video here, or browse to choose a file…</p>}
            submitTitle={!dub.cues.length ? "Process source" : dub.needsTranslation ? `Translate to ${dubLanguageName(dub.targetLanguage)}` : dub.resultIsCurrent ? "Review dub" : dub.ready ? dub.result ? "Update affected lines" : "Render dub" : !dub.voicesConfirmed ? "Choose voices" : dub.approved ? "Review pronunciations" : "Review transcript"}
            hideSubmit={dub.cues.length > 0 && !dub.needsTranslation && (choosingVoices || (!dub.ready && !dub.resultIsCurrent))}
            submitText={!dub.cues.length ? "Process" : dub.needsTranslation ? "Translate" : dub.ready && !dub.resultIsCurrent ? "Render dub" : "Review"}
            isRunning={false} disabled={blocked || !dub.source} onPromptChange={() => {}} onSubmit={submit}
            onCancel={dub.work.cancel}
            modelPicker={<ModelPicker value={dub.engine} options={dubEngines} disabled={blocked} onChange={value => dub.setEngine(value as Engine)} />}
            utilities={<Button type="button" size="icon" variant="ghost" disabled={blocked} aria-label="Choose source audio or video"
              onClick={() => void dub.choose()}><FolderOpen /></Button>} />
          {dub.sourcePreview ? <ReferencePreview path={dub.sourcePreview} label="Source excerpt" displayName={`Source excerpt · ${fileName(dub.source)}`}
            active={player === "main"} onActivate={() => setPlayer("main")} onError={dub.previewFailed} /> :
            dub.source && <p className="audio-source-empty">Source: {fileName(dub.source)}</p>}
        </div>
      </div>}
    </div>
    <aside className="subtitle-editor dub-review-sidebar" aria-label="Dub review">
      {!displayedCues.length && <p className="voice-transcript-help">Process the source to detect speakers and start review.</p>}
      {displayedCues.length > 0 && choosingVoices && <section className="dub-voice-step" aria-label="Choose voices">
        <header className="dub-step-heading"><small>Step 1 of 4</small><h2>Choose voices</h2></header>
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
      {displayedCues.length > 0 && !choosingVoices && <>
        {!reviewing && <header className="dub-step-heading">
          <small>{dub.tab === "transcript" ? "Step 2 of 4" : dub.ready ? "Step 4 of 4" : "Step 3 of 4"}</small>
          <h2>{dub.tab === "transcript" ? "Review transcript" : dub.ready ? "Render dub" : "Review pronunciations"}</h2>
          <SecondaryButton type="button" disabled={blocked} onClick={() => dub.setTab("voices")}>Change voices</SecondaryButton>
        </header>}
      <Tabs value={dub.tab} onValueChange={tab => {
        if (reviewing && tab === "pronunciations") dub.setReview(false);
        dub.setTab(tab as Dubbing["tab"]);
      }}>
        <TabsList className="settings-catalog-tabs" variant="line" aria-label="Review tabs">
          <TabsTrigger value="transcript">Transcript</TabsTrigger>
          <TabsTrigger value="pronunciations" disabled={dub.needsTranslation || !dub.approved || !dub.voicesConfirmed}>Pronunciations</TabsTrigger>
        </TabsList>
        <TabsContent value="transcript" className="dub-review-body">
          <p className="voice-transcript-help">{reviewing ? `${dubLanguageName(reviewing.options.targetLanguage)} subtitles` :
            `${dubLanguageName(dub.translatedLanguage)} · ${speakerIds.length} ${speakerIds.length === 1 ? "speaker" : "speakers"}`}</p>
          {!reviewing && <p className="voice-transcript-help">{dub.needsTranslation ?
            `Translate to ${dubLanguageName(dub.targetLanguage)} to review the new transcript.` : dub.cues.some(cue => !cue.speaker) ?
            "Assign a speaker to each unassigned line before approving." : "Review and approve the transcript before dubbing."}</p>}
          <div className="subtitle-cues">{displayedCues.map(cue => {
            const expanded = activeCue === cue.id && !reviewing && !dub.needsTranslation;
            const timing = renderedTimes.get(cue.id) ?? cue;
            const speaker = dub.voices[cue.speaker]?.preset ?? speakerLabel(cue.speaker);
            const summary = <span><small><UserRound aria-hidden="true" />{speaker}</small>
              <span>{markPronunciations(cue.translation, flaggedWords)}</span><code>{formatTimecode(timing.start)} – {formatTimecode(timing.end)}</code></span>;
            return <article className="subtitle-cue" key={cue.id}>
              {reviewing ? <div className="subtitle-cue-summary">{summary}</div> :
                <button type="button" className="subtitle-cue-summary" aria-expanded={expanded} disabled={dub.needsTranslation} onClick={() => setActiveCue(expanded ? "" : cue.id)}>
                  {summary}<ChevronDown aria-hidden="true" />
                </button>}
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
          <footer className="voice-transcript-footer">{reviewing ?
            <SecondaryButton onClick={() => void dub.exportResult(true)}>Export subtitles…</SecondaryButton> :
            <PrimaryButton disabled={blocked || !dub.transcriptReady} onClick={() => { setActiveCue(""); void dub.approve(); }}>
              {dub.approved ? "Continue to pronunciations" : "Approve transcript"}
            </PrimaryButton>}
          </footer>
        </TabsContent>
        <TabsContent value="pronunciations" className="dub-review-body">
          <p className="voice-transcript-help">{dub.names.length ? `${dub.names.length} ${dub.names.length === 1 ? "name" : "names"} flagged · ${mentions} ${mentions === 1 ? "mention" : "mentions"}` : "No names flagged."}</p>
          <div className="subtitle-cues">
            {dub.names.map(item => <PronunciationCard key={item.word} dub={dub} item={item}
              expanded={!reviewing && activeName === item.word} onExpand={() => {
                if (reviewing) dub.setReview(false);
                setActiveName(activeName === item.word ? "" : item.word);
              }} player={player} setPlayer={setPlayer} />)}
          </div>
          {!reviewing && dub.names.some(name => name.selected === null) && <footer className="voice-transcript-footer">
            <SecondaryButton disabled={blocked} onClick={dub.useSuggestions}>Use suggestions</SecondaryButton>
          </footer>}
        </TabsContent>
      </Tabs></>}
    </aside>
    <LogPanel transcription={transcription} lines={log} />
  </section>;
}
