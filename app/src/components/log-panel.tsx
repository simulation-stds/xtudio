import { useId, useLayoutEffect, useRef, useState } from "react";
import type { LogEntry, LogKind } from "@/lib/job-log";
import type { Transcription } from "@/hooks/use-transcription";
import { formatEtaDuration, type EtaEstimate } from "@/lib/eta";
import { Activity, Terminal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SecondaryButton } from "@/components/app-controls";

import { useJobActivity } from "@/hooks/use-running-jobs";

type LogPanelProps = {
  transcription?: Transcription;
  lines: LogEntry[];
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
          {onRetryToolChecks && <div className="log-retry"><SecondaryButton type="button" size="sm" onClick={onRetryToolChecks}>Retry checks</SecondaryButton></div>}
          <TerminalTranscript entries={lines} />
        </aside>
      )}
    </div>
  );
}

const terminalLabels: Record<LogKind, string> = {
  info: "INFO",
  detail: "[worker]",
  run: "RUN",
  check: "CHECK",
  progress: "PROG",
  ok: "OK",
  saved: "SAVED",
  warning: "WARN",
  error: "ERROR",
  cancelled: "STOP",
};

const terminalTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function TerminalTranscript({ entries }: { entries: LogEntry[] }) {
  const scroll = useRef<HTMLDivElement>(null);
  const followsOutput = useRef(true);

  useLayoutEffect(() => {
    const pane = scroll.current;
    if (pane && followsOutput.current) pane.scrollTop = pane.scrollHeight;
  }, [entries]);

  return (
    <div
      className="log-scroll"
      ref={scroll}
      role="region"
      aria-label="Terminal output"
      tabIndex={0}
      onScroll={(event) => {
        const pane = event.currentTarget;
        followsOutput.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 12;
      }}
    >
      <div className="terminal-transcript">
        {entries.map(entry => (
          <div className="terminal-line" data-kind={entry.kind} key={entry.id}>
            <time dateTime={new Date(entry.time).toISOString()}>{terminalTime.format(entry.time)}{" "}</time>
            <span className="terminal-label">{terminalLabels[entry.kind]}{" "}</span>
            <span className="terminal-message">
              {entry.source && <span className="terminal-source">{entry.source} · </span>}
              {entry.message.split("\n", 1)[0]}
              {entry.message.includes("\n") && <span className="terminal-detail">{entry.message.slice(entry.message.indexOf("\n"))}</span>}
              {entry.condensed > 0 && <span className="terminal-condensed">{"\n"}{entry.condensed} earlier {entry.condensed === 1 ? "update" : "updates"} condensed</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
