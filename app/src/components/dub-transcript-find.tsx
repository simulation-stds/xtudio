import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SecondaryButton, SwitchRow } from "@/components/app-controls";
import { DubCorrectionMethod, DubCorrectionRules, type useDubTranscriptCorrection } from "@/components/dub-transcript-correction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DubCue, DubLanguage } from "@/hooks/use-audio-translation";
import {
  findRuleMatches, forms, suggestionExamples, type Form, type Match, type Passage,
  type Rule, type Rules, type SearchScope, type Terms,
} from "@/lib/dub-find-rules";

type Suggestion = Record<Form, Terms>;
const empty = { source: "", translation: "", replacement: "" };
const formLabels = { singular: "Singular", plural: "Plural" };

export function useDubTranscriptFind({ cues, enabled, rulesEnabled, lookupDisabled, targetLanguage, documentKey, chat, apply }: {
  cues: DubCue[];
  enabled: boolean;
  rulesEnabled: boolean;
  lookupDisabled: boolean;
  targetLanguage: DubLanguage;
  documentKey: string;
  chat: RefObject<HTMLElement | null>;
  apply: (changes: Map<string, string>) => boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("both");
  const [overrides, setOverrides] = useState<Partial<Record<Form, Partial<Rule>>>>({});
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const [reviewUnmatched, setReviewUnmatched] = useState(false);
  const [lookup, setLookup] = useState<{ key: string; result: Suggestion | null }>();
  const prompt = query.trim();
  const requestKey = JSON.stringify([documentKey, prompt, scope, targetLanguage]);
  const suggestion = lookup?.key === requestKey ? lookup.result : undefined;
  const activeFind = open && enabled;
  const searchRules = activeFind && rulesEnabled;
  const rules: Rules = useMemo(() => ({
    singular: { ...empty, ...suggestion?.singular, ...overrides.singular },
    plural: { ...empty, ...suggestion?.plural, ...overrides.plural },
  }), [overrides, suggestion]);
  const matches = useMemo(() => findRuleMatches(cues, searchRules ? prompt : "", scope, rules),
    [cues, searchRules, prompt, scope, rules]);
  const unmatched = matches.hits.filter(match => matches.unmatched.has(match.key));
  const navigable = reviewUnmatched && unmatched.length ? unmatched : matches.hits;
  const activeIndex = Math.min(index, Math.max(0, navigable.length - 1));
  const active = navigable[activeIndex];
  const equivalent = active && matches.paired.get(active.key);

  useEffect(() => {
    if (!searchRules || lookupDisabled || !prompt || suggestion !== undefined || prompt.length > 160) return;
    let jobId: string | undefined;
    let stale = false;
    const timer = window.setTimeout(async () => {
      jobId = crypto.randomUUID();
      const request = { query: prompt, scope, targetLanguage, examples: suggestionExamples(cues, prompt, scope) };
      try {
        const result = await invoke<Suggestion>("suggest_dub_find_rules", { request, jobId });
        if (!stale) setLookup({ key: requestKey, result: result?.singular && result?.plural ? result : null });
      } catch {
        if (!stale) setLookup({ key: requestKey, result: null });
      } finally {
        jobId = undefined;
      }
    }, 500);
    return () => {
      stale = true;
      window.clearTimeout(timer);
      if (jobId) void invoke("cancel_job", { jobId }).catch(() => {});
    };
  }, [searchRules, cues, lookupDisabled, prompt, requestKey, scope, suggestion, targetLanguage]);

  useEffect(() => {
    setOpen(false);
    setQuery("");
    setOverrides({});
    setReviewUnmatched(false);
    setMessage("");
    setIndex(0);
  }, [documentKey]);

  useEffect(() => {
    if (!enabled) { setOpen(false); return; }
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "f") return;
      if (event.target instanceof Element && event.target.closest("[role=dialog], [role=menu], [role=listbox]")) return;
      event.preventDefault();
      setOpen(true);
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);

  const previewing = matches.replacements > 0;
  useEffect(() => {
    const pane = chat.current;
    const mark = (item?: Match) => item && pane?.querySelector<HTMLElement>(
      `[data-dub-find-hit="${CSS.escape(item.key)}"]`)?.getBoundingClientRect();
    const hit = mark(active);
    if (!pane || !hit) return;
    const pair = mark(equivalent);
    const top = pair ? Math.min(hit.top, pair.top) : hit.top;
    const bottom = pair ? Math.max(hit.bottom, pair.bottom) : hit.bottom;
    const fits = bottom - top <= pane.clientHeight;
    const visibleTop = fits ? top : hit.top;
    const visibleBottom = fits ? bottom : hit.bottom;
    const viewport = pane.getBoundingClientRect();
    if (visibleTop < viewport.top || visibleBottom > viewport.bottom) {
      pane.scrollTop += (visibleTop + visibleBottom - viewport.top - viewport.bottom) / 2;
    }
  }, [active, chat, equivalent, previewing]);

  function close() {
    setOpen(false);
    setMessage("");
    setReviewUnmatched(false);
    if (suggestion === null) setLookup(undefined);
    chat.current?.focus({ preventScroll: true });
  }

  function resetNavigation() {
    setReviewUnmatched(false);
    setIndex(0);
    setMessage("");
  }

  function updateRule(form: Form, field: keyof Rule, value: string) {
    setOverrides(previous => ({ ...previous, [form]: { ...previous[form], [field]: value } }));
    resetNavigation();
  }

  function move(direction: number) {
    if (navigable.length) setIndex((activeIndex + direction + navigable.length) % navigable.length);
  }

  function replaceAll() {
    if (lookupDisabled || !matches.replacements || matches.invalid) return;
    if (!apply(matches.changes)) {
      setMessage("Wait for the current audio job to finish before replacing text.");
      return;
    }
    setIndex(0);
    setReviewUnmatched(false);
    setMessage(`Replaced ${matches.replacements} ${matches.replacements === 1 ? "match" : "matches"}.`);
  }

  function renderHighlights(text: string, ranges: Match[] | undefined, offset: number): ReactNode {
    if (!ranges?.length) return text;
    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const match of ranges) {
      const start = Math.max(cursor, match.start - offset);
      const end = Math.min(text.length, match.end - offset);
      if (end <= start) continue;
      parts.push(text.slice(cursor, start), <mark className="dub-find-hit" data-dub-find-hit={match.key}
        data-current={match.key === active?.key || undefined} data-dub-find-equivalent={match.key === equivalent?.key || undefined}
        key={match.key}>{text.slice(start, end)}</mark>);
      cursor = end;
    }
    parts.push(text.slice(cursor));
    return parts;
  }

  return {
    open: activeFind, input, query, scope, rules, activeIndex, previewing, reviewUnmatched,
    total: navigable.length, counts: matches.counts, replacements: matches.replacements,
    unmatched: unmatched.length, invalid: matches.invalid, message, close, move, replaceAll, updateRule,
    checking: Boolean(prompt && suggestion === undefined && !lookupDisabled),
    unavailable: suggestion === null,
    highlight: (text: string, cueId: string, passage: Passage, offset = 0) =>
      renderHighlights(text, matches.highlights.get(cueId)?.[passage], offset),
    preview: (cueId: string) => {
      const preview = matches.previews.get(cueId);
      return preview && renderHighlights(preview.text, preview.highlights, 0);
    },
    showSource: (cueId: string) => matches.highlights.has(cueId),
    toggleUnmatched: () => { setReviewUnmatched(!reviewUnmatched); setIndex(0); setMessage(""); },
    changeQuery: (value: string) => { setQuery(value); setOverrides({}); resetNavigation(); },
    changeScope: (value: SearchScope) => { setScope(value); resetNavigation(); },
  };
}

function FindSelect<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return <Select value={value} onValueChange={value => onChange(value as T)}>
    <SelectTrigger aria-label={label} className="sidebar-select-trigger"><SelectValue /></SelectTrigger>
    <SelectContent className="sidebar-select-content" position="popper" sideOffset={4}>
      {Object.entries<string>(options).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}
    </SelectContent>
  </Select>;
}

export function DubTranscriptFind({ find, target, replaceDisabled, correction, onCorrect }: {
  find: ReturnType<typeof useDubTranscriptFind>;
  target: string;
  replaceDisabled: boolean;
  correction?: ReturnType<typeof useDubTranscriptCorrection>;
  onCorrect: (checked: boolean) => void;
}) {
  const matched = find.counts.singular + find.counts.plural;
  const status = find.message || (find.invalid ? "Each translated line can contain up to 800 characters."
    : find.checking ? "Suggesting word forms…"
      : find.unavailable ? "Word forms unavailable. Enter them manually."
        : find.query.trim() ? `${matched} ${target} matches${find.unmatched ? ` · ${find.unmatched} to review` : ""}` : "");
  const navigation = correction ?? find;
  const searchLabel = correction ? "Find in English" : "Find in transcript";
  return <section className="dub-transcript-find" aria-label="Replacement rules" onKeyDown={event => {
    if (event.key === "Escape" && !event.defaultPrevented && !correction?.pending) { event.preventDefault(); find.close(); }
  }}>
    <header className="dub-find-title">
      <h2>Replacement rules</h2>
      <div className="dub-find-actions">
        <SwitchRow checked={Boolean(correction)} onCheckedChange={onCorrect}
          disabled={correction?.pending || (replaceDisabled && !correction)}>Correct transcript</SwitchRow>
        <Button type="button" size="icon-sm" variant="ghost" disabled={correction?.pending}
          aria-label="Close replacement rules" onClick={find.close}><X aria-hidden="true" /></Button>
      </div>
    </header>
    <div className="dub-find-top">
      <div className="dub-find-input">
        <Search aria-hidden="true" />
        <Input ref={find.input} autoFocus aria-label={searchLabel} placeholder={searchLabel} disabled={correction?.waiting}
          value={find.query} maxLength={160} onChange={event => find.changeQuery(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); navigation.move(event.shiftKey ? -1 : 1); }
          }} />
      </div>
      {correction ? <DubCorrectionMethod correction={correction} language={target} /> :
        <FindSelect label="Search language" value={find.scope} onChange={find.changeScope}
          options={{ both: "Both languages", source: "Original · English", translation: `Translation · ${target}` }} />}
      <span className="dub-find-count" role="status">{navigation.total ? `${navigation.activeIndex + 1} of ${navigation.total}` : "0 hits"}</span>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Previous match" title="Previous match (Shift+Enter)"
        disabled={!navigation.total} onClick={() => navigation.move(-1)}><ChevronUp aria-hidden="true" /></Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Next match" title="Next match (Enter)"
        disabled={!navigation.total} onClick={() => navigation.move(1)}><ChevronDown aria-hidden="true" /></Button>
    </div>
    {correction ? <DubCorrectionRules correction={correction} language={target} /> : <>
    <small className="dub-find-instructions">Fill in the replacements you want to apply.</small>
    <table className="dub-find-rules">
      <thead><tr><th scope="col">Form</th><th scope="col">Original · English</th>
        <th scope="col">Find in {target}</th><th scope="col">Replace in {target}</th><th scope="col">Hits</th></tr></thead>
      <tbody>{forms.map(form => <tr key={form}>
        <th scope="row">{formLabels[form]}</th>
        <td><Input aria-label={`Original ${form}`} value={find.rules[form].source} maxLength={160}
          onChange={event => find.updateRule(form, "source", event.target.value)} /></td>
        <td><Input aria-label={`Find ${form} in ${target}`} value={find.rules[form].translation} maxLength={160}
          onChange={event => find.updateRule(form, "translation", event.target.value)} /></td>
        <td><Input aria-label={`Replace ${form} in ${target}`} value={find.rules[form].replacement} maxLength={800}
          onChange={event => find.updateRule(form, "replacement", event.target.value)} /></td>
        <td><span className="dub-find-count">{find.counts[form]}</span></td>
      </tr>)}</tbody>
    </table>
    <footer className="dub-find-footer">
      <small role="status">{status}</small>
      <div className="dub-find-actions">
        <SecondaryButton type="button" disabled={!find.unmatched} onClick={find.toggleUnmatched}>
          {find.reviewUnmatched && find.unmatched ? "All matches" : "Review unmatched"}
        </SecondaryButton>
        <Button type="button" disabled={replaceDisabled || find.invalid || !find.replacements} onClick={find.replaceAll}>
          Replace all{find.replacements > 0 ? ` (${find.replacements})` : ""}
        </Button>
      </div>
    </footer>
    </>}
  </section>;
}
