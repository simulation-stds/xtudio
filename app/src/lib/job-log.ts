export type LogKind = "info" | "detail" | "run" | "check" | "progress" | "ok" | "saved" | "warning" | "error" | "cancelled";

type LogContext = {
  notify?: "success" | "failure";
  kind?: LogKind;
  source?: string;
  operationId?: string | null;
  step?: string | null;
};

export type AppendLog = (message: string, context?: LogContext) => void;

export type LogEntry = {
  id: number;
  time: number;
  kind: LogKind;
  source?: string;
  operationId?: string | null;
  step?: string | null;
  message: string;
  condensed: number;
};

export type LogProgress = {
  jobId?: string | null;
  stage: string;
  message: string;
  progress?: number | null;
  step?: string | null;
};

const maxEntries = 250;

// Only classify known application messages. Worker output gets its own kind.
function legacyKind(message: string): LogKind {
  if (/^(?:Done:|Saved\b|\S.* saved:|Audio complete:|SUPIR complete:|VOSR complete:)/i.test(message)) return "saved";
  if (/^[^\n]+ (?:check |update |installation |install |remove |load |export )?failed(?::|\.|$)/i.test(message)) return "error";
  if (/^(?:Could not|Failed to)\b/i.test(message)) return "error";
  if (/^[^\n]+ cancell?ed(?:[.:]|$)/i.test(message)) return "cancelled";
  if (/^Checking\b/i.test(message)) return "check";
  if (/^(?:Starting|Preparing|Loading)\b|^[^\n]+ started:/i.test(message)) return "run";
  if (/^[^\n]+ ready[.:]/i.test(message)) return "ok";
  return "info";
}

export function recordLog(entries: LogEntry[], message: string, time: number, context: LogContext = {}): LogEntry[] {
  let cleanMessage = message.replace(/\r\n?/g, "\n").trimEnd();
  const kind = context.kind ?? legacyKind(cleanMessage);
  if (kind === "detail" && context.operationId && cleanMessage.includes("\n")) {
    const streamed = new Set(entries.slice(-32)
      .filter(entry => entry.kind === "detail" && entry.operationId === context.operationId)
      .map(entry => entry.message));
    cleanMessage = cleanMessage.split("\n").filter(line => !streamed.has(line)).join("\n");
  }
  if (!cleanMessage.trim()) return entries;
  const previous = entries[entries.length - 1];
  const next = { kind, source: context.source, operationId: context.operationId, step: context.step,
    message: cleanMessage, time, id: (previous?.id ?? 0) + 1, condensed: 0 };

  // Only fold consecutive updates from the same operation and phase.
  // Keeping the last row in place preserves the scroll position during a burst.
  if (kind === "progress" && context.operationId && context.step && previous?.kind === "progress"
    && previous.operationId === context.operationId && previous.source === context.source && previous.step === context.step) {
    return [...entries.slice(0, -1), { ...next, id: previous.id, condensed: previous.condensed + 1 }];
  }
  return [...entries.slice(-(maxEntries - 1)), next];
}

export function appendProgressLog(appendLog: AppendLog, event: LogProgress) {
  const { jobId: operationId, stage: source, step, message, progress } = event;
  const context = { source, operationId, step };
  if (message === "Cancelled" || step === "Cancelled") {
    appendLog(message, { ...context, kind: "cancelled" });
  } else if (step === "PyTorch fallback" || /^(?:\[warn(?:ing)?\]|warning:)/i.test(message.trimStart())) {
    appendLog(message, { ...context, kind: "warning" });
  } else if (/^(?:Finished[.!]?|Complete[.!]?|Installation complete[.!]?)$/i.test(message)) {
    appendLog(step && /^Finished[.!]?$/i.test(message) ? `${step} · finished` : message, { ...context, kind: "ok" });
  } else if (/^(?:Checking|Verifying)\b/i.test(message)) {
    appendLog(message, { ...context, kind: "check" });
  } else if (/^(?:Started[.!]?$|Preparing\b|Starting\b|Loading\b|Downloading\b|Installing\b|Separating dialogue\b|Cleaning dialogue\b|Generating (?:speech|audio)\b)/i.test(message)) {
    appendLog(step && /^Started[.!]?$/i.test(message) ? step : message, { ...context, kind: "run" });
  } else if (progress != null && Number.isFinite(progress) && progress > 0 && progress < 100) {
    appendLog(message, { ...context, kind: "progress", step: step ?? source });
  } else if (/^\[MaskGIT-Step\]/i.test(message.trimStart())) {
    appendLog(message.trimStart(), { ...context, kind: "progress", step: "MaskGIT" });
  } else {
    appendLog(message, { ...context, kind: "detail" });
  }
}

export function appendTailLog(appendLog: AppendLog, log: string) {
  if (log.trim()) {
    appendLog(log.trim().split(/\r?\n/).slice(-8).join("\n"), { kind: "detail" });
  }
}
