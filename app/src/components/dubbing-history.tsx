import { useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import { AudioHistoryItem, AudioHistoryPanel, groupAudioHistory } from "@/components/audio-history-item";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { useAudioTranslation } from "@/hooks/use-audio-translation";

export function DubbingHistory({ dub, blocked }: { dub: ReturnType<typeof useAudioTranslation>; blocked: boolean }) {
  const [selectedTab, setSelectedTab] = useState<string>();
  const [changing, setChanging] = useState(false);
  const { refresh, items, loading, error } = dub.history;
  const hasDrafts = items.some(item => item.status === "draft");
  const hasDubs = items.some(item => item.status === "dub");
  const tab = selectedTab ?? (hasDrafts && !hasDubs ? "draft" : "dub");
  useEffect(() => { void refresh(); }, [refresh]);
  const groups = useMemo(() => groupAudioHistory(items.filter(item => item.status === tab), item => item.updatedAt), [items, tab]);

  async function change(action: () => Promise<unknown>) {
    if (changing) return;
    setChanging(true);
    try { await action(); } finally { setChanging(false); }
  }

  return <AudioHistoryPanel title="Dubbing history" label="Dubbing history" className="dub-history"
    help="Open completed dubs or resume a saved draft. Archived drafts can be restored."
    refreshLabel="Refresh dubbing history" loading={loading || changing} onRefresh={() => void refresh()}>
    <Tabs value={tab} onValueChange={setSelectedTab}>
      <TabsList className="settings-catalog-tabs" variant="line" aria-label="Dubbing history views">
        <TabsTrigger value="draft">Drafts</TabsTrigger>
        <TabsTrigger value="dub">Dubs</TabsTrigger>
        <TabsTrigger value="archived">Archive</TabsTrigger>
      </TabsList>
      <TabsContent value={tab} className="dub-history-panel">
        {error && <p className="audio-library-empty" role="alert">{error}</p>}
        {!groups.length && <p className="audio-library-empty" role={loading ? "status" : undefined}>
          {loading ? "Loading history…" : tab === "draft" ? "Drafts appear when you choose a file." :
            tab === "dub" ? "Rendered dubs appear here." : "Archived drafts appear here."}
        </p>}
        <div className="audio-library-items">
          {groups.map(([date, group]) => <section key={date} aria-label={group.label}>
            <div className="audio-library-date">{group.label}</div>
            {group.items.map(item => <div className="dub-history-row" key={item.id}>
              <AudioHistoryItem label={item.label} detail={item.detail} duration={item.duration}
                pressed={item.id === dub.draftId || item.id === dub.result?.projectPath}
                disabled={blocked || changing} onOpen={item.status === "archived" ? undefined :
                  () => void change(() => item.status === "draft" ? dub.resumeDraft(item.id) : dub.openResult(item.id))} />
              {item.status !== "dub" && <Button type="button" size="icon-sm" variant="ghost" disabled={blocked || changing}
                title={item.status === "draft" ? "Archive draft" : "Restore draft"}
                aria-label={`${item.status === "draft" ? "Archive" : "Restore"} draft ${item.label}`}
                onClick={() => void change(async () => {
                  if (item.status === "draft") await dub.archiveDraft(item.id);
                  else if (await dub.history.changeStatus(item.id, "draft")) setSelectedTab("draft");
                })}>
                {item.status === "draft" ? <Archive aria-hidden="true" /> : <ArchiveRestore aria-hidden="true" />}
              </Button>}
            </div>)}
          </section>)}
        </div>
      </TabsContent>
    </Tabs>
  </AudioHistoryPanel>;
}
