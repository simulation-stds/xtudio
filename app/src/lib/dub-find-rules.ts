import type { DubCue } from "@/hooks/use-audio-translation";

export const forms = ["singular", "plural"] as const;
export type Form = typeof forms[number];
export type Passage = "source" | "translation";
export type SearchScope = Passage | "both";
export type Terms = Record<Passage, string>;
export type Rule = Terms & { replacement: string };
export type Rules = Record<Form, Rule>;
export type Range = { start: number; end: number };
export type Match = Range & { cueId: string; passage: Passage; key: string };
type Edit = Range & { text: string };

export function wordPattern(term: string) {
  if (!term.trim()) return undefined;
  const literal = term.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = "[\\p{L}\\p{M}\\p{N}_]";
  return new RegExp(`(?<!${word})${literal}(?!${word})`, "giu");
}

function ranges(text: string, pattern?: RegExp): Range[] {
  return pattern ? [...text.matchAll(pattern)].map(match => ({
    start: match.index, end: match.index + match[0].length,
  })) : [];
}

function hit(cueId: string, passage: Passage, range: Range): Match {
  return { ...range, cueId, passage, key: JSON.stringify([cueId, passage, range.start, range.end]) };
}

function overlaps(a: Range, b: Range) { return a.start < b.end && b.start < a.end; }

export function findRuleMatches(cues: DubCue[], query: string, scope: SearchScope, rules: Rules) {
  const compiled = forms.map(form => ({
    form, rule: rules[form], source: wordPattern(rules[form].source), translation: wordPattern(rules[form].translation),
  }));
  const counts = { singular: 0, plural: 0 };
  const hits: Match[] = [];
  const highlights = new Map<string, Record<Passage, Match[]>>();
  const paired = new Map<string, Match>();
  const unmatched = new Set<string>();
  const previews = new Map<string, { text: string; highlights: Match[] }>();
  const changes = new Map<string, string>();
  let replacements = 0;
  let invalid = false;
  const literal = wordPattern(query);
  if (!literal) return { counts, hits, highlights, paired, unmatched, previews, changes, replacements, invalid };

  for (const cue of cues) {
    const sourceHits: Match[] = [];
    const translationHits: Match[] = [];
    const candidates: (Edit & { form: Form })[] = [];
    for (const row of compiled) {
      const original = ranges(cue.source, row.source).map(range => hit(cue.id, "source", range));
      const translated = ranges(cue.translation, row.translation).map(range => hit(cue.id, "translation", range));
      const linked = original.length > 0 && original.length === translated.length;
      if (linked) for (const [index, match] of original.entries()) {
        paired.set(match.key, translated[index]);
        paired.set(translated[index].key, match);
      }
      if (scope !== "translation" || linked) sourceHits.push(...original);
      if (scope !== "source" || linked) translationHits.push(...translated);
      if (scope !== "translation" && original.length && !linked) {
        for (const match of original) unmatched.add(match.key);
      }
      if (scope !== "source" || linked) {
        for (const range of translated) candidates.push({ ...range, text: row.rule.replacement.trim(), form: row.form });
      }
    }

    // Keep literal search usable while word-form suggestions load or when the model is unavailable.
    if (!compiled.some(row => row.source) && scope !== "translation") {
      for (const range of ranges(cue.source, literal)) {
        const match = hit(cue.id, "source", range);
        sourceHits.push(match);
        unmatched.add(match.key);
      }
    }
    if (!compiled.some(row => row.translation) && scope !== "source") {
      for (const range of ranges(cue.translation, literal)) {
        const match = hit(cue.id, "translation", range);
        translationHits.push(match);
        unmatched.add(match.key);
      }
    }

    const unique = (entries: Match[]) => {
      const ordered = entries.sort((a, b) => a.start - b.start || b.end - a.end);
      return ordered.filter((match, index) => !ordered.slice(0, index).some(other => overlaps(match, other)));
    };
    const source = unique(sourceHits);
    const translation = unique(translationHits);
    if (source.length || translation.length) highlights.set(cue.id, { source, translation });
    const translationKeys = new Set(translation.map(match => match.key));
    if (scope !== "translation") hits.push(...source);
    if (scope !== "source") {
      hits.push(...translation.filter(match => scope !== "both" || !source.some(s => s.key === paired.get(match.key)?.key)));
    }
    const edits: Edit[] = [];
    for (const candidate of candidates) {
      const key = hit(cue.id, "translation", candidate).key;
      if (candidates.some(other => other !== candidate && overlaps(other, candidate))) {
        const visibleKey = scope === "translation" ? key : paired.get(key)?.key ?? key;
        if (visibleKey) unmatched.add(visibleKey);
        continue;
      }
      counts[candidate.form]++;
      if (candidate.text && candidate.text !== cue.translation.slice(candidate.start, candidate.end)) edits.push(candidate);
    }
    if (!edits.length) continue;
    edits.sort((a, b) => a.start - b.start);
    let cursor = 0;
    let text = "";
    const preview: Match[] = [];
    for (const edit of edits) {
      text += cue.translation.slice(cursor, edit.start);
      const start = text.length;
      text += edit.text;
      const original = hit(cue.id, "translation", edit);
      preview.push({ ...original, start, end: text.length });
      cursor = edit.end;
      translationKeys.delete(original.key);
    }
    text += cue.translation.slice(cursor);
    // Keep other matches navigable in the before/after view after earlier replacements shift offsets.
    for (const match of translation.filter(item => translationKeys.has(item.key))) {
      const shift = edits.filter(edit => edit.end <= match.start)
        .reduce((offset, edit) => offset + edit.text.length - (edit.end - edit.start), 0);
      preview.push({ ...match, start: match.start + shift, end: match.end + shift });
    }
    preview.sort((a, b) => a.start - b.start);
    if (Array.from(text).length > 800) invalid = true;
    previews.set(cue.id, { text, highlights: preview });
    changes.set(cue.id, text);
    replacements += edits.length;
  }
  return { counts, hits, highlights, paired, unmatched, previews, changes, replacements, invalid };
}

export function suggestionExamples(cues: DubCue[], query: string, scope: SearchScope) {
  const pattern = wordPattern(query);
  if (!pattern) return [];
  const exact = (text: string) => text.search(pattern) >= 0;
  return cues.filter(cue => (scope !== "translation" && exact(cue.source)) ||
    (scope !== "source" && exact(cue.translation))).slice(0, 4)
    .map(cue => ({ source: cue.source.slice(0, 500), translation: cue.translation.slice(0, 500) }));
}

export type TranscriptCorrection = { cue: DubCue; source: string; translation: string };

export function transcriptCorrectionHits(cues: DubCue[], query: string) {
  const pattern = wordPattern(query);
  if (!pattern) return [];
  return cues.flatMap(cue => {
    const matches = ranges(cue.source, pattern).map(range => hit(cue.id, "source", range));
    return matches.length ? [{ cue, matches }] : [];
  });
}

function replaceRanges(text: string, hits: Range[], replacement: string) {
  return [...hits].reverse().reduce((value, { start, end }) =>
    value.slice(0, start) + replacement + value.slice(end), text);
}

export function planTranscriptCorrections(groups: ReturnType<typeof transcriptCorrectionHits>,
  skipped: ReadonlySet<string>, correctedEnglish: string, target?: { find: string; replacement: string }) {
  const targetPattern = wordPattern(target?.find ?? "");
  const afterPattern = wordPattern(target?.replacement ?? "");
  const sourceReplacement = correctedEnglish.trim();
  return groups.map(({ cue, matches }) => {
    const selected = matches.filter(match => !skipped.has(match.key));
    const source = sourceReplacement ? replaceRanges(cue.source, selected, sourceReplacement) : cue.source;
    let translation = cue.translation;
    let unresolved = false;
    if (target && selected.length && sourceReplacement && target.replacement.trim()) {
      const targetHits = ranges(cue.translation, targetPattern);
      if (targetHits.length === matches.length) {
        const paired = targetHits.filter((_, index) => !skipped.has(matches[index].key));
        translation = replaceRanges(translation, paired, target.replacement.trim());
      } else {
        unresolved = targetHits.length !== 0 || ranges(cue.translation, afterPattern).length !== matches.length;
      }
    }
    return { cue, matches, selected: selected.length, source, translation, unresolved };
  });
}
