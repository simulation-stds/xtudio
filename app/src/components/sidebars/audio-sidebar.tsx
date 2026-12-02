import { WorkspaceInspector } from "@/components/workspace-inspector";
import { workspaceTool } from "@/lib/workspace-tools";
import type { Transcription } from "@/hooks/use-transcription";
import { useId } from "react";
import { SubtitleOptions, SubtitleSettingsActions, TranscriptionTools } from "@/components/transcription-tools";
import { FormRow, PathButton, PrimaryButton, SelectControl } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useAudioTools } from "@/hooks/use-audio-tools";
import { isAudioModel } from "@/hooks/use-audio-models";
import { FolderOpen } from "lucide-react";

type AudioSidebarProps = {
  transcription: Transcription;
  audioTools: ReturnType<typeof useAudioTools>;
  modelReady: boolean;
  onOpenAudioSettings: () => void;
  onOpenOutputFolders: () => void;
  onOpenFonts: () => void;
  outputFolder: string;
  jobProgress: number;
  jobStep: string;
};

const formatOptions = [
  { value: "mp3", label: "MP3" },
  { value: "wav", label: "WAV" },
  { value: "flac", label: "FLAC" },
  { value: "m4a", label: "M4A / AAC" },
  { value: "ogg", label: "OGG Vorbis" },
];

const bitrateOptions = ["96k", "128k", "160k", "192k", "256k", "320k"].map((value) => ({
  value,
  label: value,
}));

const sampleRateOptions = [
  { value: "source", label: "Source" },
  { value: "22050", label: "22.05 kHz" },
  { value: "32000", label: "32 kHz" },
  { value: "44100", label: "44.1 kHz" },
  { value: "48000", label: "48 kHz" },
  { value: "96000", label: "96 kHz" },
];

const channelOptions = [
  { value: "source", label: "Source" },
  { value: "1", label: "Mono" },
  { value: "2", label: "Stereo" },
];

export function AudioSidebar({ transcription, audioTools, modelReady, onOpenAudioSettings, onOpenOutputFolders, onOpenFonts, outputFolder, jobProgress, jobStep }: AudioSidebarProps) {
  const openedProject = audioTools.modelOutputs.length > 0 && !audioTools.audioPath;
  const usesModel = isAudioModel(audioTools.action);
  const isConvert = audioTools.action === "convert";
  const captionSettings = audioTools.action === "transcribe" && Boolean(transcription.project && transcription.duration);
  const groupingFormId = useId();
  const lossyFormat = ["mp3", "m4a", "ogg"].includes(audioTools.outputFormat);
  const canExport = !openedProject && audioTools.action !== "transcribe";
  const ready = !!audioTools.metadata && !!audioTools.audioPath;
  const setupRequired = ready && usesModel && !modelReady;
  const duration = audioTools.metadata?.duration ?? 0;
  const range = Math.max(0, audioTools.trimEnd - audioTools.trimStart);
  const disabled = !ready || audioTools.isRunning || audioTools.isLoading || transcription.busy || setupRequired
    || (audioTools.exportSelection && range <= 0);
  const exportSelection = audioTools.exportSelection && range < duration - 0.001;
  const selectedTool = workspaceTool("audio", audioTools.action);
  const actionLabel = isConvert ? exportSelection ? "Convert selection" : "Convert full audio"
    : audioTools.action === "trim" ? "Export range" : selectedTool?.label ?? "Run action";
  const jobResult = audioTools.currentJobResult;
  const jobFailed = jobResult?.kind === "failed";
  const jobCancelled = jobResult?.kind === "cancelled";

  const status = audioTools.isRunning ? (
    <SidebarAlert severity="running" title={actionLabel} progress={jobProgress > 0 ? jobProgress : undefined}
      actions={<Button type="button" variant="outline" onClick={audioTools.cancelAudioJob} disabled={audioTools.cancelRequested}>Cancel</Button>}>
      <p>{audioTools.cancelRequested ? "Cancellation requested…" : jobStep === "Idle" ? "Processing audio…" : jobStep}</p>
    </SidebarAlert>
  ) : setupRequired ? (
    <SidebarAlert severity="setup" title="Audio model setup required"
      actions={<Button type="button" onClick={onOpenAudioSettings}>Set up model</Button>}>
      <p>Set up the model in Settings before processing this audio.</p>
    </SidebarAlert>
  ) : jobResult?.kind === "saved" ? (
    <SavedOutputAlert key={jobResult.path} path={jobResult.path} />
  ) : jobFailed || jobCancelled ? (
    <SidebarAlert severity={jobFailed ? "failure" : "cancelled"} title={jobFailed ? "Audio job failed" : "Audio job cancelled"}
      detail={jobFailed ? jobResult.details.split(/\r?\n/, 1)[0].slice(0, 180) : undefined}
      actions={<Button type="button" disabled={disabled} onClick={audioTools.runAudioJob}>Retry</Button>}>
      <p>{jobFailed ? "Check Log for details, then retry." : "Run the job again when you’re ready."}</p>
    </SidebarAlert>
  ) : null;

  return (
    <WorkspaceInspector title={isConvert ? "Convert" : captionSettings ? "Subtitle settings" : selectedTool?.label ?? "Audio"} description={selectedTool?.description}
      status={status}
      actions={captionSettings ? <SubtitleSettingsActions tools={transcription} formId={groupingFormId} onOpenFonts={onOpenFonts} />
        : canExport && !audioTools.isRunning && !setupRequired && !jobFailed && !jobCancelled && (
        <div className="audio-sidebar-actions">
          {ready && (
            <div className="audio-output-summary">
              <code>{audioTools.outputName || audioTools.audioName}.{usesModel ? "wav" : audioTools.outputFormat}</code>
              <dl>
                <div><dt>Preview</dt><dd>{audioTools.shouldPlaySelection ? "Selection" : "Full audio"} <code>{(audioTools.shouldPlaySelection ? range : duration).toFixed(3)} s</code></dd></div>
                <div><dt>Export</dt><dd>{exportSelection ? "Selection" : "Full audio"} <code>{(exportSelection ? range : duration).toFixed(3)} s</code></dd></div>
              </dl>
            </div>
          )}
          <PrimaryButton type="button" disabled={disabled} onClick={audioTools.runAudioJob}>
            {actionLabel}
          </PrimaryButton>
        </div>
      )}>
      {!openedProject && (
        <>
          <SubtitleOptions tools={transcription} groupingFormId={captionSettings ? groupingFormId : undefined} />
          {audioTools.action === "transcribe" && (captionSettings ? (
            <details className="audio-output-disclosure"><summary>Transcription setup</summary><TranscriptionTools tools={transcription} /></details>
          ) : <TranscriptionTools tools={transcription} />)}
          {canExport && (
            <section className="audio-output-settings" aria-label="Output settings">
              <h3>Output</h3>
              {usesModel && <p className="audio-settings-note">48 kHz WAV</p>}
              {!usesModel && (
                <>
                  <div className="audio-format-fields">
                    <FormRow label="Format"><SelectControl value={audioTools.outputFormat} onChange={audioTools.setOutputFormat} options={formatOptions} /></FormRow>
                    {lossyFormat && <FormRow label="Bitrate"><SelectControl value={audioTools.bitrate} onChange={audioTools.setBitrate} options={bitrateOptions} /></FormRow>}
                  </div>
                </>
              )}
              <FormRow label="File name"><Input value={audioTools.outputName} onChange={event => audioTools.setOutputName(event.currentTarget.value)} /></FormRow>
              <div className="audio-save-to">
                <span>Save to</span>
                <PathButton type="button" onClick={onOpenOutputFolders} title="Open output folder settings">
                  <span>{outputFolder || "Default output folder"}</span><FolderOpen aria-hidden="true" />
                </PathButton>
              </div>
              {!usesModel && (
                <details className="audio-output-advanced">
                  <summary>Sample rate &amp; channels</summary>
                  <FormRow label="Sample rate"><SelectControl value={audioTools.sampleRate} onChange={audioTools.setSampleRate} options={sampleRateOptions} /></FormRow>
                  <FormRow label="Channels"><SelectControl value={audioTools.channels} onChange={audioTools.setChannels} options={channelOptions} /></FormRow>
                </details>
              )}
            </section>
          )}
        </>
      )}
    </WorkspaceInspector>
  );
}
