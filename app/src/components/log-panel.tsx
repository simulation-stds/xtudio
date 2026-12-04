import { useId, useRef, useState } from "react";
import type { Transcription } from "@/hooks/use-transcription";
import { formatEtaDuration, type EtaEstimate } from "@/lib/eta";
import { Activity, Terminal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SecondaryButton } from "@/components/app-controls";

import { useJobActivity } from "@/hooks/use-running-jobs";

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
  const activity = useJobActivity();
  const jobs = activity?.active ?? [];
  const drawerId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const safeProgress = Math.max(0, Math.min(100, progress));

  function closeLog() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="workspace-activity" onKeyDown={event => {
      if (open && event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        closeLog();
      }
    }}>
      <footer className="workspace-status">
        <span>Local processing</span>
        <Button ref={trigger} type="button" variant="ghost" size="sm" aria-expanded={open}
          aria-controls={open ? drawerId : undefined} onClick={() => open ? closeLog() : setOpen(true)}>
          {jobs.length > 0 ? <Activity aria-hidden="true" /> : <Terminal aria-hidden="true" />}
          {jobs.length > 0 ? `Jobs (${jobs.length})` : "Log"}
        </Button>
      </footer>
      {open && (
        <aside className="log-panel workspace-log" id={drawerId} aria-label="Job activity">
          <header className="workspace-log-heading">
            <h2>Log</h2>
            <Button type="button" variant="ghost" size="icon" aria-label="Close log" onClick={closeLog}>
              <X aria-hidden="true" />
            </Button>
          </header>
          {jobs.length ? (
            <section className="running-jobs" aria-label="Running jobs">
              {jobs.map(job => (
                <div className="running-job" key={job.id} aria-label={`${job.label} · ${job.sourceLabel}`}>
                  <div className="running-job-heading">
                    <div className="running-job-origin">
                      <strong>{job.label}</strong>
                      <code title={job.source || job.sourceLabel}>{job.sourceLabel}</code>
                    </div>
                    <SecondaryButton type="button" size="sm" disabled={job.cancelling}
                      aria-label={`Cancel ${job.label} for ${job.sourceLabel}`}
                      onClick={() => void activity?.tracker.cancel(job.id)}>Cancel</SecondaryButton>
                  </div>
                  <progress max={100} value={job.progress || undefined} aria-label={`${job.label} progress`} />
                  <p>{job.cancelling ? "Cancelling…" : job.step}</p>
                </div>
              ))}
            </section>
          ) : transcription?.busy ? (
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
          <div className="log-scroll">
            {onRetryToolChecks && <SecondaryButton type="button" size="sm" onClick={onRetryToolChecks}>Retry checks</SecondaryButton>}
            <pre>{lines.join("\n")}</pre>
          </div>
        </aside>
      )}
    </div>
  );
}
