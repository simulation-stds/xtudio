import type { Transcription } from "@/hooks/use-transcription";
import { SubtitleEditor } from "@/components/transcription-tools";
import { LogPanel } from "@/components/log-panel";
import { AudioPreview } from "@/components/previews/audio-preview";
import { AudioSourceBar } from "@/components/previews/audio-source-bar";
import { AudioSidebar } from "@/components/sidebars/audio-sidebar";
import type { useAudioTools } from "@/hooks/use-audio-tools";
import { isAudioModel } from "@/hooks/use-audio-models";
import { estimateAudioEta } from "@/lib/eta";

export function AudioWorkspace({
  transcription,
  audioTools,
  modelReady,
  onOpenAudioSettings,
  onOpenOutputFolders,
  onOpenFonts,
  outputFolder,
  log,
  onRetryToolChecks,
  jobProgress,
  jobStep,
}: {
  transcription: Transcription;
  audioTools: ReturnType<typeof useAudioTools>;
  modelReady: boolean;
  onOpenAudioSettings: () => void;
  onOpenOutputFolders: () => void;
  onOpenFonts: () => void;
  outputFolder: string;
  log: string[];
  onRetryToolChecks?: () => void;
  jobProgress: number;
  jobStep: string;
}) {
  const eta = isAudioModel(audioTools.action) ? undefined : estimateAudioEta({
    action: audioTools.action,
    metadata: audioTools.metadata,
    selectedDuration: Math.max(0, audioTools.trimEnd - audioTools.trimStart),
    outputFormat: audioTools.outputFormat,
    saveSelection: audioTools.saveSelection,
  });
  const captionsOpen = Boolean(transcription.displayProject && transcription.duration > 0 && transcription.tab === "subtitles" && !audioTools.modelOutputs.length);

  return (
    <section className="workspace audio-workspace" data-captions-open={captionsOpen || undefined}>
      <AudioSidebar transcription={transcription} audioTools={audioTools} modelReady={modelReady}
        onOpenAudioSettings={onOpenAudioSettings} onOpenOutputFolders={onOpenOutputFolders} onOpenFonts={onOpenFonts} outputFolder={outputFolder}
        jobProgress={jobProgress} jobStep={jobStep} />
      <div className="media-workspace-main">
        <AudioSourceBar audio={audioTools} transcription={transcription} />
        <div className="preview-stack audio-preview-stack">
          <AudioPreview transcription={transcription} audioTools={audioTools} />
        </div>
      </div>
      {captionsOpen && <SubtitleEditor tools={transcription} key={transcription.source} />}
      <LogPanel transcription={transcription} lines={log} onRetryToolChecks={onRetryToolChecks} eta={eta} progress={jobProgress} step={jobStep} />
    </section>
  );
}
