import { SavedOutputAlert } from "@/components/saved-output-alert";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Button } from "@/components/ui/button";
import type { useVideoJobs } from "@/hooks/use-video-jobs";

export function VideoJobAlert({ job, step, progress, onCancel, onRetry, retryDisabled, successTitle, cancelLabel = "Cancel" }: {
  job: NonNullable<ReturnType<typeof useVideoJobs>["currentJob"]>;
  step: string;
  progress: number;
  onCancel?: () => Promise<void>;
  onRetry: () => void;
  retryDisabled: boolean;
  successTitle?: string;
  cancelLabel?: string;
}) {
  if (job.kind === "saved") {
    return <SavedOutputAlert path={job.outputPath} title={successTitle} />;
  }

  if (job.kind === "running") {
    return (
      <SidebarAlert severity="running" title={job.label}
        detail={job.sourceLabel}
        progress={progress > 0 ? progress : undefined}
        actions={onCancel && <Button variant="outline" type="button" disabled={job.cancelling} onClick={onCancel}>
          {cancelLabel}
        </Button>}>
        <p>{job.cancelling ? "Cancellation requested…" : step}</p>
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
