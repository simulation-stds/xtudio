import { useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Button } from "@/components/ui/button";
import type { useVideoJobs } from "@/hooks/use-video-jobs";
import { fileName } from "@/lib/media-utils";

export function VideoJobAlert({ job, action, step, progress, onCancel, onRetry, retryDisabled }: {
  job: NonNullable<ReturnType<typeof useVideoJobs>["currentJob"]>;
  action: string;
  step: string;
  progress: number;
  onCancel?: () => Promise<void>;
  onRetry: () => void;
  retryDisabled: boolean;
}) {
  const [actionError, setActionError] = useState("");
  const [cancelRequested, setCancelRequested] = useState(false);

  if (job.kind === "saved") {
    const output = job.outputPath;
    return (
      <SidebarAlert severity="success" title="Export saved" detail={fileName(output)}
        actions={<Button type="button" onClick={async () => {
          setActionError("");
          try {
            await revealItemInDir(output);
          } catch {
            setActionError("Could not open the output folder.");
          }
        }}>Show in folder</Button>}>
        <p>Your file is available in the output folder.</p>
        {actionError && <p role="alert">{actionError}</p>}
      </SidebarAlert>
    );
  }

  if (job.kind === "running") {
    return (
      <SidebarAlert severity="running" title={action}
        detail={progress > 0 ? `${Math.round(progress)}%` : undefined}
        progress={progress > 0 ? progress : undefined}
        actions={onCancel && <Button variant="outline" type="button" disabled={cancelRequested} onClick={async () => {
          setActionError("");
          setCancelRequested(true);
          try {
            await onCancel();
          } catch {
            setCancelRequested(false);
            setActionError("Could not cancel this job. Try again.");
          }
        }}>Cancel</Button>}>
        <p>{cancelRequested ? "Cancellation requested…" : step === "Idle" ? "Starting…" : step}</p>
        {actionError && <p role="alert">{actionError}</p>}
      </SidebarAlert>
    );
  }

  const failed = job.kind === "failed";
  return (
    <SidebarAlert severity={failed ? "failure" : "cancelled"}
      title={failed ? "Job failed" : "Job cancelled"}
      detail={failed ? job.error.split(/\r?\n/, 1)[0].slice(0, 180) : undefined}
      actions={<Button type="button" disabled={retryDisabled} onClick={onRetry}>Retry</Button>}>
      <p>{failed ? "Check Log for details, then retry." : "Run the job again when you’re ready."}</p>
    </SidebarAlert>
  );
}
