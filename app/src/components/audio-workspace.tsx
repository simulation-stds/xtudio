import type { LogEntry } from "@/lib/job-log";
import { useRef } from "react";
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
  onOpenFonts,
  log,
  onRetryToolChecks,
  jobProgress,
  jobStep,
}: {
  transcription: Transcription;
  audioTools: ReturnType<typeof useAudioTools>;
  modelReady: boolean;
  onOpenAudioSettings: () => void;
  onOpenFonts: () => void;
  log: LogEntry[];
  onRetryToolChecks?: () => void;
  jobProgress: number;
  jobStep: string;
}) {
  const rangeStart = useRef<HTMLInputElement>(null);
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
      <AudioSidebar onSetTrimRange={() => {
        audioTools.setExportSelection(true);
        rangeStart.current?.focus();
        rangeStart.current?.select();
      }} transcription={transcription} audioTools={audioTools} modelReady={modelReady}
        onOpenAudioSettings={onOpenAudioSettings} onOpenFonts={onOpenFonts}
        />
      <div className="media-workspace-main">
        <AudioSourceBar audio={audioTools} transcription={transcription} />
        <div className="preview-stack audio-preview-stack">
          <AudioPreview startInput={rangeStart} transcription={transcription} audioTools={audioTools} />
        </div>
      </div>
      {captionsOpen && <SubtitleEditor tools={transcription} key={transcription.source} />}
      <LogPanel transcription={transcription} lines={log} onRetryToolChecks={onRetryToolChecks} eta={eta} progress={jobProgress} step={jobStep} />
    </section>
  );
}
