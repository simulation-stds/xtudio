import { useId, useRef, useState } from "react";
import type { Transcription } from "@/hooks/use-transcription";
import { SubtitleEditor } from "@/components/transcription-tools";
import { formatEtaDuration, type EtaEstimate } from "@/lib/eta";
import { Terminal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SecondaryButton } from "@/components/app-controls";

type LogPanelProps = {
  transcription?: Transcription;
  lines: string[];
  onRetryToolChecks?: () => void;
  eta?: EtaEstimate;
  progress?: number;
  step?: string;
};

export function LogPanel({ transcription, lines, onRetryToolChecks, eta, progress = 0, step = "Idle" }: LogPanelProps) {
  const [open, setOpen] = useState(false);
  const visible = open || transcription?.tab === "subtitles";
  const drawerId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const safeProgress = Math.max(0, Math.min(100, progress));

  function closeLog() {
    setOpen(false);
    if (transcription?.tab === "subtitles") transcription.setTab("log");
    trigger.current?.focus();
  }

  return (
    <div className="workspace-activity" onKeyDown={event => {
      if (visible && event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        closeLog();
      }
    }}>
      <footer className="workspace-status">
        <span>Local processing</span>
        <Button ref={trigger} type="button" variant="ghost" size="sm" aria-expanded={visible}
          aria-controls={visible ? drawerId : undefined} onClick={() => visible ? closeLog() : setOpen(true)}>
          <Terminal aria-hidden="true" />
          Log
        </Button>
      </footer>
      {visible && (
        <aside className="log-panel workspace-log" id={drawerId} aria-label="Job activity">
          <header className="workspace-log-heading">
            <h2>Log</h2>
            <Button type="button" variant="ghost" size="icon" aria-label="Close log" onClick={closeLog}>
              <X aria-hidden="true" />
            </Button>
          </header>
          {transcription?.busy ? (
            <div className="eta-panel" role="status"><strong>WhisperX</strong><span>{transcription.step}</span></div>
          ) : (
            <div className="eta-panel" title={eta?.detail || "Choose an AI model action to estimate runtime."}>
              <div className="eta-strip">
                <span>ETA</span>
                <code>{formatEtaDuration(eta?.milliseconds ?? null)}</code>
              </div>
              <progress max={100} value={safeProgress} aria-label="Job progress" />
              <div className="job-step" title={step}>{step}</div>
            </div>
          )}
          {transcription && (
            <div className="subtitle-tabs" aria-label="Results panel">
              <Button type="button" variant="ghost" size="sm" aria-pressed={transcription.tab === "subtitles"}
                onClick={() => transcription.setTab("subtitles")}>Subtitles</Button>
              <Button type="button" variant="ghost" size="sm" aria-pressed={transcription.tab === "log"}
                onClick={() => transcription.setTab("log")}>Log</Button>
            </div>
          )}
          {transcription?.tab === "subtitles" ? <SubtitleEditor tools={transcription} /> : (
            <div className="log-scroll">
              {onRetryToolChecks && <SecondaryButton type="button" size="sm" onClick={onRetryToolChecks}>Retry checks</SecondaryButton>}
              <pre>{lines.join("\n")}</pre>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
