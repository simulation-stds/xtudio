import { useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";
import { formatProgressEvent } from "@/lib/media-utils";

type ProgressEvent = {
  jobId?: string | null;
  stage: string;
  message: string;
  progress?: number | null;
  step?: string | null;
};

type UseAppLifecycleArgs = {
  appendLog: (message: string) => void;
  updateJob: (id: string, progress: number | null, step: string) => void;
  setJobProgress: Dispatch<SetStateAction<number>>;
  setJobStep: Dispatch<SetStateAction<string>>;
};

export function useAppLifecycle({ appendLog, setJobProgress, setJobStep, updateJob }: UseAppLifecycleArgs) {
  useEffect(() => {
    if (!(window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) {
      return;
    }
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    listen<ProgressEvent>("upscale-progress", (event) => {
      const progress = progressFromEvent(event.payload);
      const step = stepFromEvent(event.payload);
      if (event.payload.jobId) {
        updateJob(event.payload.jobId, progress, step);
      } else {
        if (progress !== null) setJobProgress(progress);
        setJobStep(step);
      }
      appendLog(formatProgressEvent(event.payload));
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
        return;
      }
      cleanup = unlisten;
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [appendLog, setJobProgress, setJobStep, updateJob]);
}

function progressFromEvent(event: ProgressEvent) {
  if (typeof event.progress === "number" && Number.isFinite(event.progress)) {
    return Math.max(0, Math.min(100, event.progress));
  }

  // Model Compare reports aggregate progress explicitly. Its subprocess logs
  // describe individual variations and cannot complete or restart the batch.
  if (event.stage === "Model Compare") return null;

  const normalized = `${event.stage} ${event.message}`.toLowerCase();
  if (normalized.includes("cancel") || normalized.includes("failed")) return 0;
  if (
    normalized.includes("output:") ||
    normalized.includes("done") ||
    normalized.includes("complete") ||
    normalized.includes("finished")
  ) return 100;
  if (
    normalized.includes("started") ||
    normalized.includes("temp files") ||
    normalized.includes("preparing") ||
    normalized.includes("checking")
  ) return 5;
  return null;
}

function stepFromEvent(event: ProgressEvent) {
  const explicitStep = event.step?.trim();
  if (explicitStep) return explicitStep;

  const normalized = `${event.stage} ${event.message}`.toLowerCase();
  if (normalized.includes("cancel")) return "Cancelled";
  if (normalized.includes("failed")) return "Failed";
  if (normalized.includes("output:") || normalized.includes("done") || normalized.includes("complete")) {
    return "Complete";
  }
  return event.stage;
}
