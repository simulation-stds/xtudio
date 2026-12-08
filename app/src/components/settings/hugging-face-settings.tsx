import { useEffect, useState } from "react";
import { FormRow, PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Transcription } from "@/hooks/use-transcription";

export function HuggingFaceSettings({ tools: t }: { tools: Transcription }) {
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  async function credential(action: () => Promise<void>) {
    setWorking(true); setError("");
    try { await action(); setToken(""); setEditing(false); }
    catch (failure) { setError(String(failure)); }
    finally { setWorking(false); }
  }
  return <section className="settings-shared-credential" aria-label="Hugging Face access">
    <FormRow label="Hugging Face token" help="Use a read-only Hugging Face token. Shared by speaker diarization and gated sound-effects downloads after accepting each model’s access terms. Saved securely in the system credential store, excluded from projects and logs. Leave empty to keep the current token.">
      {t.status?.tokenConfigured && !editing ? <div className="settings-token-hint"><code aria-label="Configured token hint">{t.status.tokenHint || "••••••••"}</code><Button type="button" variant="ghost" size="icon-sm" aria-label="Edit Hugging Face token" disabled={working || t.busy} onClick={() => setEditing(true)}><Pencil aria-hidden="true" /></Button></div> : <Input type="password" autoComplete="off" spellCheck={false} aria-label="Hugging Face token" placeholder="hf_…" value={token} disabled={working || t.busy} onChange={event => setToken(event.target.value)} />}

    </FormRow>
    <div className="catalog-package-actions">
      <SecondaryButton className="danger-action" disabled={working || t.busy || !t.status?.tokenConfigured} onClick={() => void credential(t.clearHuggingFaceToken)}>Remove token</SecondaryButton>
      {editing && <SecondaryButton disabled={working} onClick={() => { setEditing(false); setToken(""); setError(""); }}>Cancel</SecondaryButton>}
      {(!t.status?.tokenConfigured || editing) && <PrimaryButton disabled={working || t.busy || !token.trim()} onClick={() => void credential(() => t.saveHuggingFaceToken(token, true))}>Save token</PrimaryButton>}
    </div>
    <p role="status">{t.status?.tokenConfigured ? t.status.tokenPersistent ? "Token stored securely" : "Token available for this session" : "No token configured"}</p>
    {t.status?.credentialError && !t.status.tokenConfigured && <p role="status">{t.status.credentialError}</p>}
    {error && <p role="alert">{error}</p>}

  </section>;
}
