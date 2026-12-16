import { useCallback, useEffect, useRef, useState } from "react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import type { DubCue, DubLanguage, DubName, Engine } from "./use-audio-translation";

export type DubReviewTab = "voices" | "transcript" | "pronunciations";
export type DubHistoryStatus = "draft" | "archived" | "finished" | "dub";
export type DubHistoryItem = {
  id: string;
  status: DubHistoryStatus;
  label: string;
  detail: string;
  duration: number | null;
  updatedAt: number;
};
export type DubDraft = {
  source: string;
  preparedPath?: string | null;
  duration?: number | null;
  outputName: string;
  engine: Engine;
  targetLanguage: DubLanguage;
  translatedLanguage: DubLanguage;
  cues: DubCue[];
  names: DubName[];
  voices: Record<string, string>;
  voicesConfirmed: boolean;
  approved: boolean;
  namesDirty: boolean;
  dirtyNameCues?: string[];
  tab: DubReviewTab;
  warning: string;
  previousProject?: string | null;
};

export function useDubHistory(draftId: string, draft: DubDraft | undefined) {
  const [items, setItems] = useState<DubHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const writes = useRef(Promise.resolve());
  const pending = useRef(new Map<string, DubDraft>());
  const saving = useRef(false);
  const revision = useRef(0);
  const refreshId = useRef(0);
  const update = useCallback((item: DubHistoryItem) => {
    ++revision.current;
    setItems(previous => (item.status === "finished" ? previous.filter(entry => entry.id !== item.id) :
      [item, ...previous.filter(entry => entry.id !== item.id)]).sort((a, b) => b.updatedAt - a.updatedAt));
  }, []);

  useEffect(() => {
    if (!draftId || !draft) return;
    pending.current.set(draftId, draft);
    if (saving.current) return;
    saving.current = true;
    writes.current = (async () => {
      try {
        for (const [id, snapshot] of pending.current) {
          pending.current.delete(id);
          try {
            update(await invoke<DubHistoryItem>("save_dub_draft", { id, draft: snapshot }));
            setError("");
          } catch (reason) { setError(String(reason)); }
        }
      } finally { saving.current = false; }
    })();
  }, [draftId, draft, update]);

  const flush = useCallback(() => writes.current, []);
  const refresh = useCallback(async () => {
    const id = ++refreshId.current;
    setLoading(true);
    try {
      await flush();
      const before = revision.current;
      const next = await invoke<DubHistoryItem[]>("list_dub_history");
      if (id === refreshId.current && before === revision.current) {
        setItems(next);
        setError("");
      }
    } catch (reason) {
      if (id === refreshId.current) setError(String(reason));
    } finally {
      if (id === refreshId.current) setLoading(false);
    }
  }, [flush]);
  const changeStatus = async (id: string, status: Exclude<DubHistoryStatus, "dub">) => {
    await flush();
    try {
      update(await invoke<DubHistoryItem>("set_dub_draft_status", { id, status }));
      setError("");
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  };
  const deleteArchived = async ({ id, label }: DubHistoryItem) => {
    try {
      if (!await confirm(`Permanently delete the draft “${label}”? The original file and exported dubs will be kept.`,
        { title: "Delete archived draft", kind: "warning", okLabel: "Delete", cancelLabel: "Cancel" })) return;
      await flush();
      await invoke("delete_archived_dub_draft", { id });
      ++revision.current;
      setItems(previous => previous.filter(entry => entry.id !== id));
      setError("");
    } catch (reason) { setError(String(reason)); }
  };
  return { items, loading, error, refresh, flush, changeStatus, deleteArchived };
}
