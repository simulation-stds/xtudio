import type { AppendLog } from "@/lib/job-log";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ToolCategory } from "@/lib/app-options";

export type JobOrigin = {
  category: ToolCategory;
  action: string;
  source: string;
  label: string;
  sourceLabel: string;
};

export type RunningJob = JobOrigin & {
  id: string;
  progress: number;
  step: string;
  cancelling: boolean;
};

export function jobKey(category: ToolCategory, action: string, source: string) {
  return JSON.stringify([category, action, source]);
}

export function useRunningJobs(appendLog: AppendLog) {
  const [active, setActive] = useState<RunningJob[]>([]);
  const registered = useRef(new Map<string, { key: string; cancel?: () => Promise<boolean> }>());
  const pendingCancel = useRef(new Set<string>());

  const begin = useCallback((origin: JobOrigin, cancel?: () => Promise<boolean>) => {
    const key = jobKey(origin.category, origin.action, origin.source);
    if ([...registered.current.values()].some(entry => entry.key === key)) return null;
    const id = crypto.randomUUID();
    registered.current.set(id, { key, cancel });
    setActive(jobs => [...jobs, { ...origin, id, progress: 0, step: "Starting…", cancelling: false }]);
    return id;
  }, []);

  const finish = useCallback((id: string) => {
    registered.current.delete(id);
    pendingCancel.current.delete(id);
    setActive(jobs => jobs.filter(job => job.id !== id));
  }, []);

  const update = useCallback((id: string, progress: number | null, step: string) => {
    if (!registered.current.has(id)) return;
    setActive(jobs => {
      const current = jobs.find(job => job.id === id);
      if (!current || (current.step === step && (progress === null || progress === current.progress))) return jobs;
      return jobs.map(job => job.id === id
        ? { ...job, progress: progress ?? job.progress, step }
        : job);
    });
  }, []);

  const cancel = useCallback(async (id: string) => {
    const entry = registered.current.get(id);
    if (!entry || pendingCancel.current.has(id)) return;
    pendingCancel.current.add(id);
    setActive(jobs => jobs.map(job => job.id === id ? { ...job, cancelling: true } : job));
    try {
      const accepted = entry.cancel ? await entry.cancel() : await invoke<boolean>("cancel_job", { jobId: id });
      if (accepted || !registered.current.has(id)) return;
      appendLog("The job could not be cancelled. It may have finished.", { operationId: id, kind: "warning" });
    } catch (error) {
      appendLog(`Could not cancel job: ${String(error)}`, { operationId: id, kind: "error" });
    }
    pendingCancel.current.delete(id);
    setActive(jobs => jobs.map(job => job.id === id ? { ...job, cancelling: false } : job));
  }, [appendLog]);

  const tracker = useMemo(() => ({ begin, finish, update, cancel }), [begin, finish, update, cancel]);
  return { active, tracker };
}

export type JobTracker = ReturnType<typeof useRunningJobs>["tracker"];
export const RunningJobsContext = createContext<ReturnType<typeof useRunningJobs> | null>(null);
export const useJobActivity = () => useContext(RunningJobsContext);
