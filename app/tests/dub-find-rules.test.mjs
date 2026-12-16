import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/dub-find-rules.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});
const { findRuleMatches, transcriptCorrectionHits, planTranscriptCorrections } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const rules = {
  singular: { source: "builder", translation: "constructor", replacement: "desarrollador" },
  plural: { source: "builders", translation: "constructores", replacement: "desarrolladores" },
};

const cues = [
  { id: "paired", source: "A builder asked two builders.", translation: "Un constructor preguntó a dos constructores." },
  { id: "unpaired", source: "Builders help other builders.", translation: "Los constructores ayudan a otros." },
  { id: "target-only", source: "We hired a contractor.", translation: "Contratamos a un constructor y a un reconstructor." },
];

test("original-language replacement uses paired forms and skips mismatched occurrence counts", () => {
  const result = findRuleMatches(cues, "builder", "source", rules);
  assert.deepEqual([...result.changes], [["paired", "Un desarrollador preguntó a dos desarrolladores."]]);
  assert.deepEqual(result.counts, { singular: 1, plural: 1 });
  assert.equal(result.replacements, 2);
  assert.equal(result.unmatched.size, 2);
});

test("replaces only the filled row and respects whole-word matches", () => {
  const result = findRuleMatches(cues, "constructor", "translation", {
    ...rules, plural: { ...rules.plural, replacement: " " },
  });
  assert.deepEqual(result.counts, { singular: 2, plural: 2 });
  assert.equal(result.replacements, 2);
  assert.deepEqual([...result.changes], [
    ["paired", "Un desarrollador preguntó a dos constructores."],
    ["target-only", "Contratamos a un desarrollador y a un reconstructor."],
  ]);
});

test("a filled row with zero hits does not enable replacement", () => {
  const pluralCue = { id: "plural", source: "Builders arrived.", translation: "Llegaron los constructores." };
  const result = findRuleMatches([pluralCue], "builder", "source", {
    ...rules, plural: { ...rules.plural, replacement: "" },
  });
  assert.deepEqual(result.counts, { singular: 0, plural: 1 });
  assert.equal(result.replacements, 0);
  assert.equal(result.changes.size, 0);
});

test("bilingual search counts a linked pair once and previews updated offsets", () => {
  const result = findRuleMatches(cues, "builder", "both", rules);
  assert.equal(result.replacements, 4);
  assert.equal(result.hits.filter(match => match.cueId === "paired").length, 2);
  const preview = result.previews.get("paired");
  assert.deepEqual(preview.highlights.map(({ start, end }) => preview.text.slice(start, end)),
    ["desarrollador", "desarrolladores"]);
});

test("overlapping rules leave the shared text for review", () => {
  const conflicting = {
    singular: { ...rules.singular },
    plural: { source: "builder", translation: "constructor", replacement: "programadores" },
  };
  const result = findRuleMatches(cues, "builder", "both", conflicting);
  assert.equal(result.changes.size, 0);
  assert.ok(result.hits.some(match => result.unmatched.has(match.key)));
});

test("literal transcript correction keeps a skipped occurrence in both languages", () => {
  const cue = { id: "repeat", source: "Neercon, then Neercon.", translation: "Neercon, luego Neercon." };
  const groups = transcriptCorrectionHits([cue], "neercon");
  assert.equal(groups[0].matches.length, 2);
  const [change] = planTranscriptCorrections(groups, new Set([groups[0].matches[0].key]), "NEARCON", {
    find: "Neercon", replacement: "NEARCON",
  });
  assert.equal(change.source, "Neercon, then NEARCON.");
  assert.equal(change.translation, "Neercon, luego NEARCON.");
  assert.equal(change.unresolved, false);
});

test("unpaired Spanish spelling needs review and an already corrected line can keep its translation", () => {
  const groups = transcriptCorrectionHits([
    { id: "unpaired", source: "We attended Neercon.", translation: "Asistimos a la conferencia." },
    { id: "corrected", source: "We attended Neercon.", translation: "Asistimos a NEARCON." },
  ], "Neercon");
  const [unpaired, corrected] = planTranscriptCorrections(groups, new Set(), "NEARCON", {
    find: "Neercon", replacement: "NEARCON",
  });
  assert.equal(unpaired.unresolved, true);
  assert.equal(corrected.unresolved, false);
  assert.equal(corrected.translation, "Asistimos a NEARCON.");
});
