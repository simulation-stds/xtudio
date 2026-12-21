import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { join } from "@tauri-apps/api/path";
import { FieldLabel, SecondaryButton } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Button } from "@/components/ui/button";

type Candidate = { path: string; allocatedBytes: number; reclaimableBytes: number; reason: string };
type StorageInfo = {
  physicalPath: string;
  allocatedBytes: number;
  availableBytes: number;
  canMove: boolean;
  reviewCandidates: Candidate[];
  reviewReclaimableBytes: number;
};
type MoveResult = { physicalPath: string; backupPath: string; verifiedFiles: number };

function size(bytes: number) {
  return `${(bytes / 1024 ** 3).toLocaleString(undefined, { maximumFractionDigits: 1 })} GiB`;
}

export function ModelStorageSettings() {
  const [info, setInfo] = useState<StorageInfo>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [destination, setDestination] = useState("");
  const [review, setReview] = useState(false);
  const [moving, setMoving] = useState(false);
  const [result, setResult] = useState<MoveResult>();

  useEffect(() => {
    let active = true;
    invoke<StorageInfo>("get_runtime_storage_info")
      .then(value => { if (active) setInfo(value); })
      .catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [revision]);

  async function chooseDestination() {
    try {
      const parent = await open({ directory: true, multiple: false, title: "Choose model storage location" });
      if (typeof parent === "string") {
        setDestination(await join(parent, "Xtudio-runtimes"));
        setError("");
      }
    } catch (reason) { setError(String(reason)); }
  }

  async function move() {
    setMoving(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await invoke<MoveResult>("move_runtime_storage", { destination }));
      setDestination("");
      setRevision(value => value + 1);
    } catch (reason) {
      setError(String(reason));
    } finally { setMoving(false); }
  }

  return <>
    <div className="settings-folder-row">
      <div>
        <h3><FieldLabel help="Stores downloaded weights and installed tool runtimes.">Models and runtimes</FieldLabel></h3>
        <code>{info?.physicalPath || "Checking storage…"}</code>
      </div>
    </div>
    {info && <p className="settings-note">{size(info.allocatedBytes)} used · {size(info.availableBytes)} available</p>}
    <div className="settings-model-storage-actions">
      <SecondaryButton type="button" disabled={!info || moving} onClick={() => setReview(value => !value)}>
        {review ? "Close storage review" : "Review storage…"}
      </SecondaryButton>
      <SecondaryButton type="button" disabled={!info?.canMove || moving} onClick={() => void chooseDestination()}>
        {moving ? "Moving installations…" : "Move installations…"}
      </SecondaryButton>
    </div>
    <p className="settings-note">Move existing files between drives. Old files are kept until the new location is verified.</p>
    {info && !info.canMove && <p className="settings-note">Storage migration is available in an isolated staging workspace.</p>}
    {review && info && <section className="settings-folder-confirm" aria-label="Review storage">
      <p>{info.reviewCandidates.length} older or incomplete installations available for review. Approximately {size(info.reviewReclaimableBytes)} of unique disk space may be reclaimable after reference checks.</p>
      {info.reviewCandidates.map(candidate => <div className="settings-model-storage-candidate" key={candidate.path}>
        <code>{candidate.path}</code><span title={candidate.reason}>{size(candidate.reclaimableBytes)}</span>
      </div>)}
    </section>}
    {destination && <section className="settings-folder-confirm" aria-label="Confirm moving models and runtimes">
      <p>Copy and verify the installed files to <code>{destination}</code>. Wait for the operation to finish before starting a new job.</p>
      <div>
        <SecondaryButton type="button" disabled={moving} onClick={() => setDestination("")}>Cancel</SecondaryButton>
        <Button type="button" disabled={moving} onClick={() => void move()}>{moving ? "Copying and verifying…" : "Move installations"}</Button>
      </div>
    </section>}
    {error && <SidebarAlert severity="failure" title="Model storage operation failed"
      actions={<SecondaryButton type="button" disabled={moving} onClick={() => { setError(""); setRevision(value => value + 1); }}>Retry</SecondaryButton>}>
      <p>{error}</p>
    </SidebarAlert>}
    {result && <p role="status" className="settings-note">Moved and verified {result.verifiedFiles.toLocaleString()} files. Backup: <code>{result.backupPath}</code></p>}
  </>;
}
