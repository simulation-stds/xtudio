import { SettingsPath } from "@/components/settings/settings-path";
import { captionWords, transcriptWords } from "@/lib/caption-words";
import { drawCaption } from "@/lib/caption-renderer";
import { useEffect, useRef, useState } from "react";
import { FieldLabel, FormRow, PrimaryButton, SecondaryButton, SelectControl, SwitchRow } from "@/components/app-controls";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { ChevronDown, Pencil, Search, UserRound, X } from "lucide-react";
import type { Transcription } from "@/hooks/use-transcription";
import { defaultGroupingOptions } from "@/lib/subtitle-grouping";
import { defaultSubtitleStyle, subtitleFonts, type SubtitleStyle, type SubtitleCue, validSubtitleStyle, resolvedSubtitleStyle, subtitleTimestamp } from "@/lib/subtitles";

const languages = [{ value: "en", label: "English" }, { value: "es", label: "Spanish" }, { value: "fr", label: "French" }, { value: "de", label: "German" }, { value: "it", label: "Italian" }, { value: "pt", label: "Portuguese" }, { value: "ja", label: "Japanese" }, { value: "zh", label: "Chinese" }];

export function TranscriptionTools({ tools: t, installationOnly = false }: { tools: Transcription; installationOnly?: boolean }) {
  const modelFields = <>
    <FormRow label="Processing" help="Choose CPU or an available NVIDIA GPU for WhisperX."><SelectControl value={t.device} onChange={t.setDevice} disabled={t.busy} options={[{ value: "cpu", label: "CPU" }, { value: "cuda", label: "NVIDIA GPU" }]} /></FormRow>
    <FormRow label="Model" help="Larger speech models can improve recognition and usually require more memory and processing time."><SelectControl value={t.model} onChange={t.setModel} disabled={t.busy} options={[{ value: "tiny", label: "Tiny — smallest" }, { value: "base", label: "Base" }, { value: "small", label: "Small — balanced" }, { value: "medium", label: "Medium" }, { value: "turbo", label: "Turbo" }, { value: "large-v3", label: "Large v3" }]} /></FormRow>
  </>;
  const feedback = <>
    {t.busy && <SecondaryButton type="button" onClick={() => void t.cancel()}>Cancel</SecondaryButton>}
    <p role="status">{t.busy ? t.step : t.status?.installed ? "Ready" : t.status ? "Set up WhisperX in Settings → Tool catalog → Audio." : "Checking transcription setup…"}</p>
    {t.error && <p className="transcription-error" role="alert">{t.error}</p>}
  </>;
  if (installationOnly) return <>
    <SpeakerDetectionSettings tools={t} />
    <div className="catalog-runtime-options">
      <div className="transcription-setup">
        {modelFields}
        <p>Installed once for your user account. Downloads Python, WhisperX and the selected models; allow several GB of free space. Your media is processed locally.</p>
        <FormRow label="Initial alignment language" help="Sets the language whose alignment model is prepared during setup."><SelectControl value={t.setupLanguage} onChange={t.setSetupLanguage} disabled={t.busy} options={languages} /></FormRow>
        <p>Other models and alignment languages download on first use. Complete their downloads before working offline.</p>
        <SettingsPath label="Storage" showLabel path={t.status?.path} />
        {t.device === "cuda" && t.status && !t.status.gpuAvailable && <p>No NVIDIA GPU detected. Use CPU or check your GPU driver.</p>}
      </div>
    </div>
    <p role="status">{t.busy ? t.step : t.status?.installed ? "Ready" : !t.status ? "Checking transcription setup…" : "Ready for setup"}</p>
    {t.error && <p className="transcription-error" role="alert">{t.error}</p>}
    <div className="catalog-package-actions">
      {t.status?.installed && <>
        <SecondaryButton className="danger-action" disabled={t.busy || t.blocked} onClick={() => void t.remove(false)}>Remove runtime</SecondaryButton>
        <SecondaryButton className="danger-action" disabled={t.busy || t.blocked} onClick={() => void t.remove(true)}>Remove runtime and models</SecondaryButton>
      </>}
      {(t.status?.installed || !t.status) && <SecondaryButton disabled={t.busy || t.blocked || (!t.status && !t.error)} onClick={() => void t.refresh()}>{t.status ? "Check installation" : "Retry check"}</SecondaryButton>}
      {t.busy && <SecondaryButton onClick={() => void t.cancel()}>Cancel</SecondaryButton>}
      <PrimaryButton disabled={t.busy || t.blocked || !t.status} onClick={() => void t.setup()}>{t.status?.installed ? "Repair / download model" : "Set up transcription"}</PrimaryButton>
    </div>
  </>;
  return <div className="panel transcription-tools">
    <h2>WhisperX transcription</h2>
    {modelFields}
    <FormRow label="Language" help="Choose the spoken language, or let WhisperX detect it from the audio."><SelectControl value={t.language} onChange={next => { t.setLanguage(next); if (next !== "auto") t.setSetupLanguage(next); }} disabled={t.busy} options={[{ value: "auto", label: "Detect automatically" }, ...languages]} /></FormRow>
    <SwitchRow help="Transcribe the marked range instead of the full media file." checked={t.selectionOnly} onCheckedChange={t.setSelectionOnly}>Transcribe selection only</SwitchRow>
    {t.status?.installed && <PrimaryButton type="button" disabled={t.busy || t.blocked || t.isGroupingPreview || !t.source || !t.duration} onClick={() => void t.run()}>Transcribe{t.project ? " again" : ""}</PrimaryButton>}
    {feedback}
  </div>;
}

function SpeakerDetectionSettings({ tools: t }: { tools: Transcription }) {
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  async function credential(action: () => Promise<void>) {
    setWorking(true); setError("");
    try { await action(); setToken(""); }
    catch (failure) { setError(String(failure)); }
    finally { setWorking(false); }
  }
  return <section className="transcription-setup speaker-detection-settings" aria-label="Automatic speaker detection setup">
    <h3>Automatic speaker detection</h3>
    <p>WhisperX uses pyannote Community-1 to detect different voices locally. Accept the model conditions with your Hugging Face account, then add a token with read access.</p>
    <div className="catalog-package-actions">
      <SecondaryButton type="button" onClick={() => void openUrl("https://huggingface.co/pyannote/speaker-diarization-community-1").catch(() => setError("Could not open the model conditions."))}>Model conditions</SecondaryButton>
      <SecondaryButton type="button" onClick={() => void openUrl("https://huggingface.co/settings/tokens").catch(() => setError("Could not open Hugging Face token settings."))}>Get a read token</SecondaryButton>
    </div>
    <FormRow label="Hugging Face token" help="Used to download the speaker-detection model after its access terms are accepted.">
      <Input type="password" autoComplete="off" spellCheck={false} aria-label="Hugging Face token" placeholder={t.status?.tokenConfigured ? "Token configured · enter to replace" : "hf_…"} value={token} disabled={working || t.busy} onChange={event => setToken(event.target.value)} />
    </FormRow>
    <SwitchRow help="Save the token in this computer’s credential store for future speaker detection." checked={remember} onCheckedChange={setRemember}>Remember securely on this computer</SwitchRow>
    <small>Remembered tokens use the system credential store. Otherwise the token lasts for this app session. Tokens are excluded from subtitle projects and logs.</small>
    <div className="catalog-package-actions">
      <SecondaryButton className="danger-action" disabled={working || t.busy || !t.status?.tokenConfigured} onClick={() => void credential(t.clearHuggingFaceToken)}>Remove token</SecondaryButton>
      <SecondaryButton disabled={working || t.busy || !token.trim()} onClick={() => void credential(() => t.saveHuggingFaceToken(token, remember))}>Save token</SecondaryButton>
    </div>
    <p role="status">{t.status?.tokenConfigured ? t.status.tokenPersistent ? "Token stored securely" : "Token available for this session" : "No token configured"} · {t.status?.speakerModelReady ? "Speaker model ready" : "Speaker model needs setup"}</p>
    {t.status?.credentialError && !t.status.tokenConfigured && <p role="status">{t.status.credentialError}</p>}
    {error && <p role="alert" className="transcription-error">{error}</p>}
    <div className="catalog-package-actions">
      {t.status?.speakerModelReady && <SecondaryButton className="danger-action" type="button" disabled={t.busy || t.blocked || working} onClick={() => void t.removeSpeakers()}>Remove speaker model</SecondaryButton>}
      <PrimaryButton type="button" disabled={t.busy || t.blocked || working || !t.status?.installed || !t.status.tokenConfigured} onClick={() => void t.setupSpeakers()}>{t.status?.speakerModelReady ? "Verify / repair speaker model" : "Set up speaker detection"}</PrimaryButton>
    </div>
    {!t.status?.installed && <small>Set up the selected WhisperX processing runtime first.</small>}
    <small>Model: pyannote/speaker-diarization-community-1 · CC BY 4.0. Once set up, detection uses downloaded models without uploading your recording.</small>
  </section>;
}

export function SubtitleOptions({ tools: t, groupingFormId }: { tools: Transcription; groupingFormId?: string }) {
  const project = t.project;
  if (!project || !t.duration) return null;
  return <section className="panel subtitle-options" aria-label="Subtitle options">
    {t.tab !== "subtitles" && <SecondaryButton type="button" onClick={() => t.setTab("subtitles")}>Review captions</SecondaryButton>}
    <SubtitleStyleControls tools={t} />
    <SubtitleGroupingControls tools={t} formId={groupingFormId} />
    {!groupingFormId && <SubtitleExport tools={t} />}
    <details className="video-output-disclosure subtitle-appearance-details">
      <summary>Preview and speakers</summary>
      <SwitchRow help="Scrolls the subtitle list to keep the cue at the current playhead in view." checked={t.follow} onCheckedChange={t.setFollow}>Follow playback</SwitchRow>
      <SwitchRow help="Displays subtitles over the media preview." checked={t.captions} onCheckedChange={t.setCaptions}>Show captions</SwitchRow>
      <fieldset disabled={t.busy || t.isGroupingPreview} className="subtitle-edit-fields">
        <SwitchRow help="Run speaker detection to label who speaks in each subtitle cue." checked={t.speakersEnabled} onCheckedChange={t.setSpeakersEnabled}>Add speakers</SwitchRow>
        {t.speakersEnabled && <FormRow label="Number of speakers" help="Leave blank to detect the number automatically.">
          <Input type="number" min={1} max={50} step={1} placeholder="Automatic" aria-label="Number of speakers" value={t.speakerCount} onChange={event => t.setSpeakerCount(event.target.value)} />
        </FormRow>}
        <SecondaryButton type="button" disabled={t.busy || t.blocked || !t.status?.speakerModelReady || !project.cues.length} onClick={() => void t.detectSpeakers()}>Detect speakers{project.speakerDetection ? " again" : ""}</SecondaryButton>
        {!t.status?.speakerModelReady && <small>Set up automatic speaker detection in Settings → Tool catalog → Audio.</small>}
        {project.speakerDetection && <small>Detected {project.speakerDetection.count} speakers. Rename them below.</small>}
        {t.speakersEnabled && <div className="subtitle-speakers">
          <FieldLabel help="Rename speaker labels to make them easier to identify in the caption editor and supported exports.">Speaker names</FieldLabel>
          {Object.entries(project.speakers).map(([id, name]) => <FormRow key={id} label={id}><Input aria-label={`Name for ${id}`} value={name} onChange={e => t.updateProject(p => ({ ...p, speakers: { ...p.speakers, [id]: e.target.value } }))} /></FormRow>)}
          <SecondaryButton type="button" onClick={() => t.updateProject(p => {
            let n = 1; while (`speaker-${n}` in p.speakers) n++;
            return { ...p, speakers: { ...p.speakers, [`speaker-${n}`]: `Speaker ${n}` } };
          })}>Add another speaker</SecondaryButton>
        </div>}
      </fieldset>
    </details>
    {t.busy && <SecondaryButton type="button" onClick={() => void t.cancel()}>Cancel</SecondaryButton>}
  </section>;
}

export function SubtitleExport({ tools: t }: { tools: Transcription }) {
  const { exportFormat: format, setExportFormat: setFormat, exportMode, setExportMode } = t;
  const [zero, setZero] = useState(false);
  const [speakers, setSpeakers] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savedPath, setSavedPath] = useState<string>();
  if (!t.project) return null;

  async function exportCaptions() {
    setExporting(true);
    setSavedPath(undefined);
    try {
      const includeSpeakers = speakers && t.speakersEnabled;
      const path = exportMode === "file"
        ? await t.exportProject(format as "srt" | "vtt" | "txt" | "ass" | "json", zero, includeSpeakers)
        : await t.exportVideo(exportMode === "both" ? format as "srt" | "vtt" | "ass" : undefined, includeSpeakers);
      setSavedPath(path);
    } finally {
      setExporting(false);
    }
  }
  return (
    <Dialog>
      <DialogTrigger asChild><PrimaryButton type="button" disabled={t.isGroupingPreview}>Export captions…</PrimaryButton></DialogTrigger>
      <DialogContent className="subtitle-export-modal">
        <DialogHeader>
          <DialogTitle>Export captions</DialogTitle>
          <DialogDescription>Choose what to save from this caption project.</DialogDescription>
        </DialogHeader>
        <FormRow label="Export" help="Choose a subtitle file, a video with captions burned in, or both."><SelectControl value={exportMode} disabled={t.busy} onChange={next => { setExportMode(next); if (next === "both" && !["srt", "vtt", "ass"].includes(format)) setFormat("srt"); }} options={[{value:"file",label:"Subtitle file"},{value:"video",label:"Captioned video (MP4)",disabled:!t.frame},{value:"both",label:"Video + subtitle file",disabled:!t.frame}]} /></FormRow>
        {exportMode !== "video" && <FormRow label="Export format" help="Choose the file format used by the target player or editing tool.">
          <SelectControl value={format} onChange={setFormat} options={[{ value: "srt", label: "SRT" }, { value: "vtt", label: "VTT" }, { value: "ass", label: "ASS (styled subtitles)" }, ...(exportMode === "file" ? [{ value: "txt", label: "Text" }, { value: "json", label: "Project (with edits)" }] : [])]} />
        </FormRow>}
        {exportMode === "file" && <SwitchRow help="Subtracts the selection start time so exported subtitle timestamps begin at zero." checked={zero} onCheckedChange={setZero}>Start export at selection zero</SwitchRow>}
        {t.speakersEnabled && <SwitchRow help="Adds speaker labels to exported subtitle text." checked={speakers} onCheckedChange={setSpeakers}>Include speaker names in export</SwitchRow>}
        <div className="subtitle-export">
          <PrimaryButton type="button" disabled={exporting || t.isGroupingPreview || t.busy || (exportMode !== "file" && !t.frame) || (exportMode === "both" && !["srt","vtt","ass"].includes(format))} onClick={() => void exportCaptions()}>Export</PrimaryButton>
          <SecondaryButton type="button" disabled={t.isGroupingPreview} onClick={() => void t.saveAll().catch(() => {})}>Save project</SecondaryButton>
        </div>
        {exportMode !== "file" && t.frame && t.videoEffects.settings.enabled && <small>Enabled video effects are included in this export.</small>}
        {exportMode !== "file" && <small>Exports the full video with captions permanently visible. Subtitle files use source timing. Word effects and rounded boxes are preserved in the video; ASS uses basic styling.</small>}
        {t.captionExport.running && <div role="status"><progress aria-label="Captioned video export progress" value={t.captionExport.progress} max={1}/><p>{t.captionExport.message}</p></div>}
        {t.error && <p role="alert" className="transcription-error">{t.error}</p>}
        {savedPath && <SavedOutputAlert key={savedPath} path={savedPath} title="Export saved" description="Your file is in the Captions output folder." />}
        {t.saveError ? <p role="alert" className="transcription-error">Could not save: {t.saveError}</p> : <small role="status">{t.saving ? "Saving edits…" : "Edits save automatically on this computer. Export a project to keep a portable copy."}</small>}
      </DialogContent>
    </Dialog>
  );
}

export function SubtitleSettingsActions({ tools, formId, onOpenFonts }: { tools: Transcription; formId: string; onOpenFonts: () => void }) {
  return (
    <>
      <SecondaryButton type="submit" form={formId} disabled={tools.busy || tools.blocked || !tools.project?.cues.length}>Preview grouping</SecondaryButton>
      <SecondaryButton type="button" onClick={onOpenFonts}>Manage fonts…</SecondaryButton>
      <SubtitleExport tools={tools} />
    </>
  );
}

function SubtitleStyleNumber({ label, min, max, step, value, onChange }: { label: string; min: number; max: number; step: number; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const valid = draft.trim() !== "" && Number(draft) >= min && Number(draft) <= max;
  return <Input aria-label={label} aria-invalid={!valid} type="number" min={min} max={max} step={step} value={draft}
    onChange={event => {
      const next = event.target.value; setDraft(next);
      if (next.trim() && Number(next) >= min && Number(next) <= max) onChange(Number(next));
    }} onBlur={() => setDraft(String(value))} />;
}

function SubtitleStyleControls({ tools: t }: { tools: Transcription }) {
  const style = resolvedSubtitleStyle(t.project?.subtitleStyle);
  const update = (patch: Partial<SubtitleStyle>) => t.updateProject(p => ({ ...p, subtitleStyle: { ...(p.subtitleStyle ?? defaultSubtitleStyle), ...patch } }));
  return <section className="subtitle-styling" aria-label="Subtitle styling">
    <h3>Appearance</h3>
    <fieldset disabled={t.busy || t.isGroupingPreview} className="subtitle-edit-fields">
      <SubtitlePresets style={style} update={update}/>
      <FormRow label="Typeface" help="Choose the font used for caption preview and styled video exports."><SelectControl value={style.font} onChange={font => update({ font: font as SubtitleStyle["font"] })} options={[...new Set([...subtitleFonts, ...t.fontLibrary.fonts.map(f => f.family), style.font])].map(font => ({ value: font, label: font }))} /></FormRow>
      <details className="video-output-disclosure subtitle-appearance-details">
        <summary>Advanced appearance</summary>
        <FormRow label="Font size" help="Pixels on a 1080p frame. Scales with the preview and exported video."><SubtitleStyleNumber label="Subtitle font size" min={12} max={120} step={1} value={style.size} onChange={size => update({ size })} /></FormRow>
        <FormRow label="Text color" help="Sets the fill color of subtitle letters."><Input aria-label="Subtitle text color" type="color" value={style.color} onChange={e => update({ color: e.target.value })} /></FormRow>
        <FormRow label="Outline width" help="Controls the thickness of the stroke around each letter."><SubtitleStyleNumber label="Subtitle outline width" min={0} max={8} step={0.5} value={style.outline} onChange={outline => update({ outline })} /></FormRow>
        <FormRow label="Outline color" help="Sets the color of the stroke around subtitle letters."><Input aria-label="Subtitle outline color" type="color" value={style.outlineColor} onChange={e => update({outlineColor:e.target.value})}/></FormRow>
        <FormRow label="Background color" help="Sets the fill behind captions or individual word boxes."><Input aria-label="Subtitle background color" type="color" value={style.backgroundColor} onChange={e => update({backgroundColor:e.target.value})}/></FormRow>
        <FormRow label="Background mode" help="Choose a full-caption box, individual word boxes, or a spoken-word highlight."><SelectControl value={style.backgroundMode} onChange={backgroundMode=>update({backgroundMode:backgroundMode as SubtitleStyle["backgroundMode"]})} options={[{value:"caption",label:"Whole caption"},{value:"words",label:"Individual word boxes"},{value:"active-word",label:"Highlight spoken word"}]}/></FormRow>
        {style.backgroundMode === "active-word" && <><FormRow label="Highlight background" help="Sets the background of the word being spoken."><Input aria-label="Word highlight background" type="color" value={style.highlightColor} onChange={e=>update({highlightColor:e.target.value})}/></FormRow><FormRow label="Highlight text" help="Sets the text color of the word being spoken."><Input aria-label="Word highlight text" type="color" value={style.highlightTextColor} onChange={e=>update({highlightTextColor:e.target.value})}/></FormRow></>}
        <SwitchRow help="Use heavier letter strokes in the rendered captions." checked={style.bold} onCheckedChange={bold=>update({bold})}>Bold</SwitchRow>
        <SwitchRow help="Render the captions in capital letters while keeping the edited text intact." checked={style.uppercase} onCheckedChange={uppercase=>update({uppercase})}>Uppercase</SwitchRow>
        <FormRow label="Background padding" help="Adds space between caption text and the edge of its background."><SubtitleStyleNumber label="Subtitle background padding" min={0} max={40} step={1} value={style.padding} onChange={padding=>update({padding})}/></FormRow>
        <FormRow label="Rounded corners" help="Rounds the corners of caption backgrounds and word boxes."><SubtitleStyleNumber label="Subtitle background corner radius" min={0} max={40} step={1} value={style.radius} onChange={radius=>update({radius})}/></FormRow>
        <FormRow label={`Background opacity · ${style.backgroundOpacity}%`} help="Zero is transparent. One hundred percent makes the caption background solid."><input aria-label="Subtitle background opacity" type="range" min={0} max={100} step={1} value={style.backgroundOpacity} onChange={e => update({ backgroundOpacity: Number(e.target.value) })} /></FormRow>
        <FormRow label="Position" help="Place the captions near the top, center, or bottom of the frame."><SelectControl value={style.position} onChange={position => update({ position: position as SubtitleStyle["position"] })} options={[{ value: "top", label: "Top" }, { value: "center", label: "Center" }, { value: "bottom", label: "Bottom" }]} /></FormRow>
        <SecondaryButton type="button" onClick={() => update(resolvedSubtitleStyle())}>Reset subtitle style</SecondaryButton>
      </details>
    </fieldset>
    {t.fontLibrary.error && <small role="alert" className="transcription-error">{t.fontLibrary.error}</small>}
    {!(subtitleFonts as readonly string[]).includes(style.font) && !t.fontLibrary.fonts.some(font=>font.family===style.font) && <small role="alert">This project’s font is missing. Add it in Settings → Fonts before exporting video.</small>}
  </section>;
}

function SubtitlePresets({style,update}:{style:SubtitleStyle;update:(style:Partial<SubtitleStyle>)=>void}) {
  const [name,setName]=useState("");
  const [saved,setSaved]=useState<{name:string;style:SubtitleStyle}[]>(()=>{try{const value=JSON.parse(localStorage.getItem("subtitle-style-presets")||"[]");return Array.isArray(value)?value.filter(v=>typeof v?.name==="string"&&validSubtitleStyle(v.style)):[];}catch{return [];}});
  const [error,setError]=useState("");
  const store=(next:typeof saved)=>{try{localStorage.setItem("subtitle-style-presets",JSON.stringify(next));setSaved(next);setError("");}catch{setError("Could not save style presets on this computer.");}};
  return <div className="subtitle-presets"><FormRow label="Style preset" help="Apply a built-in or saved set of caption styling options."><SelectControl value="choose" onChange={value=>{if(value==="clean")update(resolvedSubtitleStyle());else if(value==="bold")update({...resolvedSubtitleStyle(),bold:true,uppercase:true,outline:4,backgroundOpacity:0});else if(value==="highlight")update({...resolvedSubtitleStyle(),bold:true,backgroundMode:"active-word",backgroundOpacity:100});else if(value.startsWith("saved-")){const preset=saved[Number(value.slice(6))];if(preset)update(preset.style);}}} options={[{value:"choose",label:"Choose a preset"},{value:"clean",label:"Clean captions"},{value:"bold",label:"Bold outline"},{value:"highlight",label:"Word highlight"},...saved.map((p,i)=>({value:`saved-${i}`,label:p.name}))]}/></FormRow>
    <details className="video-output-disclosure subtitle-appearance-details"><summary>Manage presets</summary>
      <Input aria-label="Subtitle preset name" value={name} maxLength={60} placeholder="Name this style…" onChange={e=>setName(e.target.value)}/>
      <SecondaryButton disabled={!name.trim()} onClick={()=>{store([...saved.filter(p=>p.name!==name.trim()),{name:name.trim(),style:{...style}}]);setName("");}}>Save style preset</SecondaryButton>
      {saved.map((p,i)=><SecondaryButton key={p.name} onClick={()=>store(saved.filter((_,index)=>index!==i))}>Remove preset: {p.name}</SecondaryButton>)}
      {error&&<small role="alert">{error}</small>}
    </details>
  </div>;
}

function WordTimingEditor({tools:t,cue}:{tools:Transcription;cue:SubtitleCue}) {
  const result=captionWords(cue,t.displayProject?.language);
  function change(index:number,patch:{start?:number;end?:number}){const words=transcriptWords(result.words, cue.words);words[index]={...words[index],...patch};t.updateCue(cue.id,{words,wordTimingEstimated:result.estimated});}
  return <details className="subtitle-word-timings"><summary>Word timings{result.estimated?" · estimated":""}</summary>
    {result.estimated&&<small>Text edits or missing alignment require timing review. Adjust the words, then confirm after listening.</small>}
    {result.words.map((word,index)=><div key={index} className="subtitle-word-time"><button type="button" onClick={()=>t.seek(word.start)}>{word.text}</button><div className="subtitle-timing">
      <SubtitleTimeInput label="Word start (s)" help="Time in seconds when this word begins. The start must stay within the cue and follow the previous word." value={word.start} min={index?result.words[index-1].end:cue.start} max={word.end-.001} disabled={t.isGroupingPreview} onCommit={start=>change(index,{start})}/>
      <SubtitleTimeInput label="Word end (s)" help="Time in seconds when this word ends. The end must precede the next word or the end of the cue." value={word.end} min={word.start+.001} max={result.words[index+1]?.start??cue.end} disabled={t.isGroupingPreview} onCommit={end=>change(index,{end})}/>
    </div></div>)}
    {result.estimated&&!!result.words.length&&<SecondaryButton disabled={t.isGroupingPreview} onClick={()=>t.updateCue(cue.id,{words:transcriptWords(result.words, cue.words),wordTimingEstimated:false})}>Confirm reviewed word timings</SecondaryButton>}
  </details>;
}

function SubtitleGroupingControls({ tools: t, formId }: { tools: Transcription; formId?: string }) {
  const options = t.project?.subtitleGrouping ?? defaultGroupingOptions;
  const [maxWords, setMaxWords] = useState(String(options.maxWords));
  const [preset, setPreset] = useState([3, 5, 8, 12].includes(options.maxWords) ? String(options.maxWords) : "custom");
  const [maxLines, setMaxLines] = useState(options.maxLines);
  const [punctuation, setPunctuation] = useState(options.breakOnPunctuation);
  useEffect(() => {
    setMaxWords(String(options.maxWords));
    setPreset([3, 5, 8, 12].includes(options.maxWords) ? String(options.maxWords) : "custom");
    setMaxLines(options.maxLines); setPunctuation(options.breakOnPunctuation);
  }, [t.project?.source, t.project?.subtitleGrouping]);
  const count = Number(maxWords);
  const valid = !!maxWords.trim() && Number.isInteger(count) && count >= 1 && count <= 50;
  return <form id={formId} className="subtitle-grouping" aria-label="Subtitle grouping" onSubmit={event => {
    event.preventDefault();
    if (valid && t.project?.cues.length) t.previewGrouping({ maxWords: count, maxLines, breakOnPunctuation: punctuation });
  }}>
    <h3>Block grouping</h3>
    <fieldset disabled={t.busy || t.blocked} className="subtitle-edit-fields">
      <FormRow label="Maximum words per block" help="Limits how many words are grouped into a subtitle cue.">
        <SelectControl value={preset} onChange={value => {
          t.cancelGroupingPreview(); setPreset(value); if (value !== "custom") setMaxWords(value);
        }} options={[3, 5, 8, 12].map(value => ({ value: String(value), label: `${value} words` })).concat([{ value: "custom", label: "Custom" }])} />
      </FormRow>
      {preset === "custom" && <FormRow label="Custom word limit" help="Set your own maximum number of words per subtitle block.">
        <Input type="number" min={1} max={50} step={1} required aria-label="Maximum words per block" value={maxWords} onChange={event => { t.cancelGroupingPreview(); setMaxWords(event.target.value); }} />
      </FormRow>}
      <FormRow label="Maximum text lines" help="Limits the number of lines shown together in a subtitle block.">
        <SelectControl value={String(maxLines)} onChange={value => { t.cancelGroupingPreview(); setMaxLines(Number(value)); }} options={[{ value: "1", label: "1 line" }, { value: "2", label: "2 lines" }]} />
      </FormRow>
      <SwitchRow help="Prefer starting a new subtitle block after sentence-ending punctuation." checked={punctuation} onCheckedChange={value => { t.cancelGroupingPreview(); setPunctuation(value); }}>Break at sentence endings</SwitchRow>
      <small>Different speaker labels and long pauses stay separate. Shorter blocks are allowed.</small>
      {!formId && <PrimaryButton type="submit" disabled={!valid || !t.project?.cues.length}>Preview grouping</PrimaryButton>}
      {t.groupingPreview && <div className="subtitle-grouping-notice" role="status">
        <strong>{t.project?.cues.length} → {t.groupingPreview.project.cues.length} blocks</strong>
        <span>Preview only. Nothing is saved until you apply.</span>
        {t.groupingPreview.estimatedBlocks > 0 && <span>Split timing is estimated for {t.groupingPreview.estimatedBlocks} edited or unaligned source {t.groupingPreview.estimatedBlocks === 1 ? "block" : "blocks"}. Text and speaker labels are kept.</span>}
      </div>}
      {t.isGroupingPreview && <div className="subtitle-export">
        <PrimaryButton type="button" onClick={t.applyGrouping}>Apply grouping</PrimaryButton>
        <SecondaryButton type="button" onClick={t.cancelGroupingPreview}>Cancel preview</SecondaryButton>
      </div>}
      {t.canUndoGrouping && !t.isGroupingPreview && <SecondaryButton type="button" onClick={t.undoGrouping}>Undo grouping</SecondaryButton>}
      {t.groupingUndoBlocked && <small>Further subtitle edits were made. Undo is disabled to protect those edits.</small>}
    </fieldset>
  </form>;
}

export function SubtitleCaption({ tools: t }: { tools: Transcription }) {
  const element = useRef<HTMLDivElement | null>(null), canvas = useRef<HTMLCanvasElement | null>(null);
  const [bounds, setBounds] = useState({width:960,height:540});
  const visible = t.captions && !!t.displayProject;
  useEffect(()=>{
    const parent=element.current?.parentElement;if(!parent)return;
    const measure=()=>setBounds({width:parent.clientWidth||960,height:parent.clientHeight||540});
    const observer=new ResizeObserver(measure);observer.observe(parent);measure();return()=>observer.disconnect();
  },[visible]);
  const ratio=t.frame&&t.frame.width>0&&t.frame.height>0?t.frame.width/t.frame.height:bounds.width/bounds.height;
  const height=Math.min(bounds.height,bounds.width/ratio),width=height*ratio;
  useEffect(()=>{
    if(!canvas.current||!visible)return;
    canvas.current.height=t.frame?.height||1080;canvas.current.width=t.frame?.width||Math.round(1080*ratio);
    const media=element.current?.closest(".video-shell, .audio-preview-shell")?.querySelector<HTMLMediaElement>("video, audio");
    let frame=0,lastKey="";
    const draw=()=>{
      const time=media&&!media.paused?media.currentTime:t.currentTime;
      const cue=t.displayProject?.cues.find(c=>time>=c.start&&time<c.end);
      const style=resolvedSubtitleStyle(t.displayProject?.subtitleStyle);
      const word=cue&&style.backgroundMode==="active-word"?captionWords(cue,t.displayProject?.language).words.findIndex(w=>time>=w.start&&time<w.end):-1;
      const key=`${cue?.id}:${word}`;
      if(key!==lastKey&&canvas.current){drawCaption(canvas.current,cue,time,style,t.displayProject?.language);lastKey=key;}
      frame=requestAnimationFrame(draw);
    };draw();return()=>cancelAnimationFrame(frame);
  },[visible,t.activeCue,t.currentTime,t.displayProject,t.displayProject?.subtitleStyle,t.displayProject?.language,t.frame?.width,t.frame?.height,ratio,t.fontLibrary.revision]);
  if(!visible)return null;
  return <div ref={element} className="subtitle-caption" aria-live="off"><canvas ref={canvas} aria-label={t.activeCue?.text || "Subtitle preview"} style={{position:"absolute",left:(bounds.width-width)/2,top:(bounds.height-height)/2,width,height}}/></div>;
}

export function SubtitleEditor({ tools: t }: { tools: Transcription }) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [expandedCue, setExpandedCue] = useState<string | null>(null);
  const active = useRef<HTMLElement | null>(null);
  const editor = useRef<HTMLElement | null>(null);
  const project = t.displayProject;
  useEffect(() => {
    const focused = document.activeElement;
    const editing = focused instanceof HTMLElement && focused.matches("input, textarea, [role='combobox']") && editor.current?.contains(focused);
    if (t.follow && !editing && !expandedCue) active.current?.scrollIntoView({ block: "nearest" });
  }, [t.activeCue?.id, t.follow, expandedCue]);
  useEffect(() => { if (t.isGroupingPreview) setQuery(""); }, [t.isGroupingPreview]);
  if (!project) return null;
  const cues = project.cues.filter(c => c.text.toLowerCase().includes(query.trim().toLowerCase()));
  const speakers = t.speakersEnabled ? Object.entries(project.speakers) : [];
  return (
    <aside ref={editor} className="subtitle-editor" aria-label="Captions">
      <header className="subtitle-toolbar">
        <h2>Captions</h2>
        {speakers.length > 0 && <span className="subtitle-speaker-count"><UserRound aria-hidden="true" /><code>{speakers.length}</code> {speakers.length === 1 ? "speaker" : "speakers"}</span>}
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Search captions" aria-expanded={searchOpen} onClick={() => {
          setSearchOpen(!searchOpen);
          if (searchOpen) setQuery("");
        }}><Search aria-hidden="true" /></Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Close captions" onClick={() => t.setTab("log")}><X aria-hidden="true" /></Button>
      </header>
      <div className="subtitle-cues">
        {searchOpen && <Input autoFocus aria-label="Search captions" placeholder="Search captions…" value={query} onChange={event => setQuery(event.target.value)} />}
        {t.isGroupingPreview && <p className="subtitle-grouping-notice" role="status">Grouping preview · not saved</p>}
        {project.warnings?.map((warning, index) => <p key={index} role="status" className="transcription-error">{warning}</p>)}
        {t.error && <p role="alert" className="transcription-error">{t.error}</p>}
        {!cues.length && <p>{project.cues.length ? "No matching captions." : "No speech was detected in this range."}</p>}
        {cues.map(cue => {
          const expanded = expandedCue === cue.id;
          const current = t.activeCue?.id === cue.id;
          return (
            <article key={cue.id} ref={current ? active : undefined} className="subtitle-cue" data-active={current || undefined}>
              <button type="button" className="subtitle-cue-summary" aria-expanded={expanded} onClick={() => setExpandedCue(expanded ? null : cue.id)}>
                <span>
                  {t.speakersEnabled && cue.speaker && <small><UserRound aria-hidden="true" />{project.speakers[cue.speaker] || cue.speaker}</small>}
                  <span>{cue.text}</span>
                  <code>{subtitleTimestamp(cue.start)} – {subtitleTimestamp(cue.end)}</code>
                </span>
                <ChevronDown aria-hidden="true" />
              </button>
              {expanded && <SubtitleCueEditor tools={t} cue={cue} speakers={speakers} />}
            </article>
          );
        })}
      </div>
    </aside>
  );
}

function SubtitleCueEditor({ tools: t, cue, speakers }: { tools: Transcription; cue: SubtitleCue; speakers: [string, string][] }) {
  const [editMode, setEditMode] = useState<"text" | "speaker" | null>(null);
  const [draft, setDraft] = useState(cue.text);
  return (
    <fieldset className="subtitle-cue-editor" disabled={t.busy || t.isGroupingPreview}>
      <div className="subtitle-cue-actions">
        <Button type="button" variant="outline" size="icon-sm" aria-label="Edit caption text" aria-pressed={editMode === "text"} onClick={() => {
          setDraft(cue.text);
          setEditMode(editMode === "text" ? null : "text");
        }}><Pencil aria-hidden="true" /></Button>
        {t.speakersEnabled && <Button type="button" variant="outline" size="icon-sm" aria-label="Change speaker" aria-pressed={editMode === "speaker"}
          onClick={() => setEditMode(editMode === "speaker" ? null : "speaker")}><UserRound aria-hidden="true" /></Button>}
        <SecondaryButton type="button" onClick={() => t.seek(cue.start)}>Seek to caption</SecondaryButton>
      </div>
      {editMode === "text" && <>
        <textarea autoFocus aria-label="Caption text" value={draft} onChange={event => setDraft(event.target.value)} />
        <div className="subtitle-cue-actions subtitle-cue-edit-actions">
          <SecondaryButton type="button" onClick={() => setEditMode(null)}>Cancel</SecondaryButton>
          <PrimaryButton type="button" onClick={() => { t.updateCue(cue.id, { text: draft }); setEditMode(null); }}>Save text</PrimaryButton>
        </div>
      </>}
      {editMode === "speaker" && <FormRow label="Speaker" help="Choose the speaker label assigned to the selected subtitle.">
        <SelectControl value={cue.speaker || ""} onChange={speaker => { t.updateCue(cue.id, { speaker: speaker || undefined }); setEditMode(null); }}
          options={[{ value: "", label: "Unassigned speaker" }, ...speakers.map(([value, label]) => ({ value, label }))]} />
      </FormRow>}
      <div className="subtitle-timing">
        <SubtitleTimeInput label="Start (s)" help="Time in seconds when this caption first appears." value={cue.start} min={0} max={cue.end - .001} onCommit={start => t.updateCue(cue.id, { start })} />
        <SubtitleTimeInput label="End (s)" help="Time in seconds when this caption stops appearing." value={cue.end} min={cue.start + .001} max={t.duration || undefined} onCommit={end => t.updateCue(cue.id, { end })} />
      </div>
      {cue.timingEstimated && <small className="subtitle-timing-note">Estimated split timing</small>}
      <WordTimingEditor tools={t} cue={cue} />
    </fieldset>
  );
}

export function SubtitleTimeline({ tools: t, visibleStart = 0, visibleEnd = t.duration }: { tools: Transcription; visibleStart?: number; visibleEnd?: number }) {
  if (!t.displayProject || !t.duration) return null;
  const range = visibleEnd - visibleStart;
  if (range <= 0) return null;
  return <div className="subtitle-track" aria-label="Subtitle timeline">
    {t.displayProject.cues.filter(cue => cue.end > visibleStart && cue.start < visibleEnd).map(cue => <button key={cue.id} type="button"
      className={t.activeCue?.id === cue.id ? "is-active" : ""}
      style={{ left: `${(Math.max(cue.start, visibleStart) - visibleStart) / range * 100}%`, width: `${(Math.min(visibleEnd, cue.end) - Math.max(cue.start, visibleStart)) / range * 100}%` }}
      title={`${subtitleTimestamp(cue.start)}: ${cue.text}`}
      aria-label={`Seek to subtitle: ${cue.text}`} onClick={() => { t.seek(cue.start); t.setTab("subtitles"); }}>{cue.text}</button>)}
  </div>;
}

function SubtitleTimeInput({ label, help, value, min, max, onCommit, disabled = false }: {
  disabled?: boolean; label: string; help: string; value: number; min: number; max?: number; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState("");
  useEffect(() => { setDraft(String(value)); }, [value]);
  function commit() {
    const next = Number(draft);
    if (!draft.trim() || !Number.isFinite(next) || next < min || (max !== undefined && next > max)) {
      setDraft(String(value)); setError("Enter a time within this cue's valid range."); return;
    }
    setError(""); onCommit(Math.round(next * 1000) / 1000);
  }
  return <label><FieldLabel help={help}>{label}</FieldLabel><Input aria-label={label} disabled={disabled} type="number" min={min} max={max} step="0.001" value={draft}
    aria-invalid={!!error} onChange={e => { setDraft(e.target.value); setError(""); }} onBlur={commit}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setDraft(String(value)); setError(""); } }} />
    {error && <small role="alert">{error}</small>}
  </label>;
}
