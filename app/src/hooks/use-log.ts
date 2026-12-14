import { useCallback, useState } from "react";
import { recordLog, type AppendLog, type LogEntry } from "@/lib/job-log";

export function useLog() {
  const [log, setLog] = useState<LogEntry[]>(() => recordLog([], "Simulation Studio ready. Choose a video or image to begin.", Date.now()));
  const [notification, setNotification] = useState<{ id: number; outcome: "success" | "failure" } | null>(null);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobStep, setJobStep] = useState("Idle");

  const appendLog = useCallback<AppendLog>((message, context) => {
    const time = Date.now();
    setLog((items) => recordLog(items, message, time, context));
    const legacyOutcome = context?.kind ? null
      : /^(Job failed:|Audio failed:|SUPIR failed:|VOSR failed:)/i.test(message) ? "failure"
      : /^(Done:|Audio complete:|SUPIR complete:|VOSR complete:)/i.test(message) ? "success" : null;
    const outcome = context?.notify ?? legacyOutcome;
    if (outcome) {
      setNotification((previous) => ({ id: (previous?.id ?? 0) + 1, outcome }));
    }
  }, []);

  const resetJobProgress = useCallback(() => {
    setJobProgress(0);
    setJobStep("Idle");
  }, []);

  return {
    log,
    notification,
    jobProgress,
    jobStep,
    appendLog,
    resetJobProgress,
    setJobProgress,
    setJobStep,
  };
}
