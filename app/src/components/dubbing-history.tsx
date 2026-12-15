import { useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, RefreshCw } from "lucide-react";
import { AudioHistoryItem, groupAudioHistory } from "@/components/audio-history-item";
import { FieldLabel } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { useAudioTranslation } from "@/hooks/use-audio-translation";

export function DubbingHistory({ dub, blocked }: { dub: ReturnType<typeof useAudioTranslation>; blocked: boolean }) {
  const [tab, setTab] = useState("draft");
  const [changing, setChanging] = useState(false);
  const { refresh, items, loading, error } = dub.history;
  useEffect(() => { void refresh(); }, [refresh]);
  const groups = useMemo(() => groupAudioHistory(items.filter(item => item.status === tab), item => item.updatedAt), [items, tab]);

  async function change(action: () => Promise<unknown>) {
    if (changing) return;
    setChanging(true);
    try { await action(); } finally { setChanging(false); }
  }

  return <section className="dub-history" aria-label="Dubbing history">
    <header>
      <h3><FieldLabel help="Open completed dubs or resume a saved draft. Archived drafts can be restored.">Dubbing history</FieldLabel></h3>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Refresh dubbing history" disabled={loading || changing} onClick={() => void refresh()}>
        <RefreshCw aria-hidden="true" />
      </Button>
    </header>
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="settings-catalog-tabs" variant="line" aria-label="Dubbing history views">
        <TabsTrigger value="draft">Drafts</TabsTrigger>
        <TabsTrigger value="dub">Dubs</TabsTrigger>
        <TabsTrigger value="archived">Archive</TabsTrigger>
      </TabsList>
      <TabsContent value={tab} className="dub-history-panel">
        {error && <p className="settings-note" role="alert">{error}</p>}
        {!groups.length && <p className="settings-note" role={loading ? "status" : undefined}>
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
                  else if (await dub.history.changeStatus(item.id, "draft")) setTab("draft");
                })}>
                {item.status === "draft" ? <Archive aria-hidden="true" /> : <ArchiveRestore aria-hidden="true" />}
              </Button>}
            </div>)}
          </section>)}
        </div>
      </TabsContent>
    </Tabs>
  </section>;
}
