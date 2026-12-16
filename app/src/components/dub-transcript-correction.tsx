import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { planTranscriptCorrections, transcriptCorrectionHits, wordPattern, type TranscriptCorrection } from "@/lib/dub-find-rules";
import type { DubCue, useAudioTranslation } from "@/hooks/use-audio-translation";

type Dubbing = ReturnType<typeof useAudioTranslation>;
type Method = "spelling" | "retranslate";
type Correction = ReturnType<typeof useDubTranscriptCorrection>;

function markCorrection(text: string, term: string) {
  const pattern = wordPattern(term);
  if (!pattern) return text;
  const spans: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    spans.push(text.slice(end, match.index), <mark key={match.index}>{match[0]}</mark>);
    end = match.index + match[0].length;
  }
  spans.push(text.slice(end));
  return spans;
}

export function useDubTranscriptCorrection({ dub, query, enabled, blocked, chat }: {
  dub: Dubbing;
  query: string;
  enabled: boolean;
  blocked: boolean;
  chat: RefObject<HTMLElement | null>;
}) {
  const [correctedEnglish, setCorrectedEnglish] = useState("");
  const [targetFind, setTargetFind] = useState<string>();
  const [targetReplacement, setTargetReplacement] = useState<string>();
  const [method, setMethod] = useState<Method>("spelling");
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ plan: ReturnType<typeof planTranscriptCorrections>; translations: Map<string, string> }>();

  const exactTarget = targetFind ?? query;
  const correctedTarget = targetReplacement ?? correctedEnglish;
  const matches = useMemo(() => transcriptCorrectionHits(dub.cues, enabled ? query : ""), [dub.cues, query, enabled]);
  const plan = useMemo(() => planTranscriptCorrections(matches, skipped, correctedEnglish,
    method === "spelling" ? { find: exactTarget, replacement: correctedTarget } : undefined),
  [matches, skipped, correctedEnglish, method, exactTarget, correctedTarget]);
  const rows = useMemo(() => new Map(plan.map(row => [row.cue.id, row])), [plan]);
  const hits = useMemo(() => matches.flatMap(row => row.matches), [matches]);
  const activeIndex = Math.min(index, Math.max(0, hits.length - 1));
  const active = hits[activeIndex];
  const proposals = preview?.plan === plan ? preview.translations : undefined;
  const selected = plan.filter(row => row.selected > 0);
  const selectedCount = selected.reduce((count, row) => count + row.selected, 0);
  const changes = selected.filter(row => row.source !== row.cue.source || row.translation !== row.cue.translation);
  const invalid = changes.some(row => Array.from(row.source).length > 1200 || Array.from(row.translation).length > 800);
  const unresolved = selected.some(row => row.unresolved);
  const waiting = pending || blocked;
  const canApply = !waiting && !!correctedEnglish.trim() && !!changes.length && !invalid && (
    method === "spelling" ? !!correctedTarget.trim() && !unresolved : Boolean(proposals)
  );

  useEffect(() => {
    setCorrectedEnglish("");
    setMethod("spelling");
  }, [dub.source]);

  useEffect(() => {
    setIndex(0);
    setSkipped(new Set());
    setTargetFind(undefined);
    setTargetReplacement(undefined);
    setPreview(undefined);
    setNotice("");
    setError("");
  }, [query, enabled, dub.source]);

  useEffect(() => {
    const pane = chat.current;
    const mark = active && pane?.querySelector<HTMLElement>(
      `[data-dub-correction-hit="${CSS.escape(active.key)}"]`);
    if (!pane || !mark) return;
    const bounds = mark.getBoundingClientRect();
    const viewport = pane.getBoundingClientRect();
    if (bounds.top < viewport.top || bounds.bottom > viewport.bottom) {
      pane.scrollTop += (bounds.top + bounds.bottom - viewport.top - viewport.bottom) / 2;
    }
  }, [active, chat]);

  function clearFeedback() {
    setNotice("");
    setError("");
  }

  function toggle(key: string) {
    clearFeedback();
    setSkipped(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function move(direction: number) {
    if (hits.length) setIndex((activeIndex + direction + hits.length) % hits.length);
  }

  async function retranslate() {
    clearFeedback();
    setPending(true);
    try {
      setPreview({ plan, translations: await dub.previewCueCorrections(changes) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setPending(false); }
  }

  function apply() {
    if (!canApply) return;
    const corrections: TranscriptCorrection[] = changes.map(row => ({
      cue: row.cue, source: row.source, translation: proposals?.get(row.cue.id) ?? row.translation,
    }));
    if (!dub.applyCueCorrections(corrections)) {
      setError("The transcript changed while you were reviewing. Check the current lines and try again.");
      return;
    }
    setPreview(undefined);
    setSkipped(new Set());
    setError("");
    setNotice(`Applied corrections to ${corrections.length} ${corrections.length === 1 ? "line" : "lines"}.`);
  }

  function originalPassage(cue: DubCue) {
    const row = rows.get(cue.id);
    if (!row) return cue.source;
    const spans: ReactNode[] = [];
    let end = 0;
    for (const match of row.matches) {
      spans.push(cue.source.slice(end, match.start), <mark key={match.key} className="dub-find-hit"
        data-dub-correction-hit={match.key} data-current={match.key === active?.key || undefined}>
        {cue.source.slice(match.start, match.end)}
      </mark>);
      end = match.end;
    }
    spans.push(cue.source.slice(end), row.source !== cue.source &&
      <span className="dub-correction-proposed" key="preview" aria-label="Corrected English">{markCorrection(row.source, correctedEnglish)}</span>);
    return spans;
  }

  function translationPreview(cue: DubCue) {
    const text = method === "spelling" ? rows.get(cue.id)?.translation : proposals?.get(cue.id);
    if (text === undefined || text === cue.translation) return;
    return <span className="dub-correction-proposed" aria-label="Proposed translation">
      {method === "spelling" ? markCorrection(text, correctedTarget) : text}
    </span>;
  }

  return {
    active, activeIndex, total: hits.length, selectedCount, move, rows, skipped, toggle, method, pending, waiting,
    exactTarget, correctedTarget, correctedEnglish, originalPassage, translationPreview, invalid, unresolved,
    previewing: changes.length > 0, hasProposal: Boolean(proposals), canApply, notice, error, retranslate, apply,
    cancel: dub.work.cancel,
    changeMethod: (value: Method) => { setMethod(value); clearFeedback(); },
    changeEnglish: (value: string) => { setCorrectedEnglish(value); clearFeedback(); },
    changeTargetFind: (value: string) => { setTargetFind(value); clearFeedback(); },
    changeTargetReplacement: (value: string) => { setTargetReplacement(value); clearFeedback(); },
  };
}

export function DubCorrectionMethod({ correction, language }: { correction: Correction; language: string }) {
  return <Select value={correction.method} disabled={correction.waiting}
    onValueChange={value => correction.changeMethod(value as Method)}>
    <SelectTrigger aria-label={`Update ${language}`} className="sidebar-select-trigger dub-correction-method"><SelectValue /></SelectTrigger>
    <SelectContent className="sidebar-select-content" position="popper" sideOffset={4}>
      <SelectItem value="spelling">Match spelling</SelectItem>
      <SelectItem value="retranslate">Retranslate affected lines</SelectItem>
    </SelectContent>
  </Select>;
}

export function DubCorrectionRules({ correction, language }: { correction: Correction; language: string }) {
  const spelling = correction.method === "spelling";
  const status = correction.error || correction.notice || (correction.invalid
    ? "Use up to 1,200 English and 800 translated characters per line."
    : correction.unresolved
      ? `Check the ${language} spelling of selected matches or preview a retranslation.`
      : `${correction.total} ${correction.total === 1 ? "match" : "matches"} · ${correction.selectedCount} selected`);
  return <>
    <table className="dub-find-rules dub-correction-rules">
      <thead><tr><th scope="col">Correct English to</th>
        {spelling && <><th scope="col">Find in {language}</th><th scope="col">Replace in {language}</th></>}
        <th scope="col">Hits</th></tr></thead>
      <tbody><tr>
        <td><Input aria-label="Correct English to" value={correction.correctedEnglish} maxLength={160} disabled={correction.waiting}
          onChange={event => correction.changeEnglish(event.target.value)} /></td>
        {spelling && <>
          <td><Input aria-label={`Find in ${language}`} value={correction.exactTarget} maxLength={160} disabled={correction.waiting}
            onChange={event => correction.changeTargetFind(event.target.value)} /></td>
          <td><Input aria-label={`Replace in ${language}`} value={correction.correctedTarget} maxLength={160} disabled={correction.waiting}
            onChange={event => correction.changeTargetReplacement(event.target.value)} /></td>
        </>}
        <td><span className="dub-find-count">{correction.total}</span></td>
      </tr></tbody>
    </table>
    <footer className="dub-find-footer">
      <small role={correction.error || correction.invalid ? "alert" : "status"}>{status}</small>
      <div className="dub-find-actions">
        {correction.pending && <SecondaryButton type="button" onClick={() => void correction.cancel()}>Cancel preview</SecondaryButton>}
        {!spelling && !correction.hasProposal ?
          <Button type="button" disabled={correction.waiting || correction.invalid || !correction.previewing}
            onClick={() => void correction.retranslate()}>
            {correction.pending ? "Retranslating…" : "Preview retranslation"}
          </Button> :
          <Button type="button" disabled={!correction.canApply} onClick={correction.apply}>
            Apply {correction.selectedCount ? `${correction.selectedCount} ` : ""}{correction.selectedCount === 1 ? "correction" : "corrections"}
          </Button>}
      </div>
    </footer>
  </>;
}

export function DubCorrectionMatchControls({ correction, cue, player }: {
  correction: Correction;
  cue: DubCue;
  player: ReactNode;
}) {
  const row = correction.rows.get(cue.id);
  if (!row) return null;
  return <div className="dub-correction-row">
    <div className="dub-correction-checks">
      {row.matches.map((match, index) => <label key={match.key}>
        <input type="checkbox" checked={!correction.skipped.has(match.key)} disabled={correction.waiting}
          onChange={() => correction.toggle(match.key)} />
        {row.matches.length === 1 ? "Include match" : `Include match ${index + 1}`}
      </label>)}
    </div>
    {player}
  </div>;
}
