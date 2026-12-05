import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { FieldLabel, SecondaryButton } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Button } from "@/components/ui/button";

export function PreviewCacheSettings({ folder, savedFolder, defaultFolder, canBrowse, isSaving, onBrowse }: {
  folder: string;
  savedFolder: string;
  defaultFolder?: string;
  canBrowse: boolean;
  isSaving: boolean;
  onBrowse: () => void;
}) {
  const [size, setSize] = useState("Checking size…");
  const [clearState, setClearState] = useState<"idle" | "confirm" | "running" | "cleared">("idle");
  const [clearError, setClearError] = useState("");
  const [sizeRevision, setSizeRevision] = useState(0);
  const needsSave = Boolean(savedFolder && savedFolder !== folder);
  const clearDisabled = !folder || needsSave || isSaving;

  useEffect(() => {
    const subscription = listen<string>("preview-cache-updated", event => {
      if (event.payload === folder) setSizeRevision(revision => revision + 1);
    });
    return () => { void subscription.then(unlisten => unlisten()).catch(() => {}); };
  }, [folder]);

  useEffect(() => {
    let active = true;
    invoke<string>("preview_cache_size", { folder })
      .then(label => { if (active) setSize(label); })
      .catch(() => { if (active) setSize("Size unavailable"); });
    return () => { active = false; };
  }, [folder, sizeRevision]);

  async function clearCache() {
    setClearState("running");
    setClearError("");
    try {
      await invoke("clear_preview_cache", { folder });
      setClearState("cleared");
    } catch (error) {
      setClearError(String(error));
      setClearState("idle");
    } finally {
      setSizeRevision(revision => revision + 1);
    }
  }

  return (
    <>
      <div className="settings-folder-row">
        <div><h3><FieldLabel help="Stores timeline thumbnails so they can be reused when you reopen a video.">Preview cache</FieldLabel></h3><code>{folder || defaultFolder || "preview-cache"}</code></div>
        {canBrowse && <SecondaryButton type="button" aria-label="Browse preview cache folder" onClick={onBrowse}>Browse…</SecondaryButton>}
      </div>
      <p className="settings-note" role="status">Timeline thumbnails · {size}</p>
      {clearState === "confirm" ? (
        <section className="settings-folder-confirm" aria-label="Confirm clearing the preview cache">
          <p>Clear cached timeline thumbnails under <code>{folder}</code>? Xtudio will recreate them when you reopen a video.</p>
          <div>
            <SecondaryButton type="button" onClick={() => setClearState("idle")}>Cancel</SecondaryButton>
            <Button type="button" variant="destructive" disabled={clearDisabled} onClick={() => void clearCache()}>Clear preview cache</Button>
          </div>
        </section>
      ) : (
        <div>
          {clearError && <SidebarAlert severity="failure" title="Couldn’t clear the preview cache"><p>{clearError}</p></SidebarAlert>}
          <SecondaryButton className="danger-action" type="button" disabled={clearDisabled || clearState === "running"} onClick={() => setClearState("confirm")}>
            {clearState === "running" ? "Clearing preview cache…" : "Clear preview cache…"}
          </SecondaryButton>
          {needsSave && <p className="settings-note">Save the folder change before clearing this cache.</p>}
          {clearState === "cleared" && <p className="settings-note" role="status">Preview cache cleared.</p>}
        </div>
      )}
    </>
  );
}
