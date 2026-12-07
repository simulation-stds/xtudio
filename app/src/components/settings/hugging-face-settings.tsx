import { useEffect, useState } from "react";
import { FormRow, PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { Input } from "@/components/ui/input";
import type { Transcription } from "@/hooks/use-transcription";

export function HuggingFaceSettings({ tools: t }: { tools: Transcription }) {
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  const [token, setToken] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  async function credential(action: () => Promise<void>) {
    setWorking(true); setError("");
    try { await action(); setToken(""); }
    catch (failure) { setError(String(failure)); }
    finally { setWorking(false); }
  }
  return <section className="settings-shared-credential" aria-label="Hugging Face access">
    <FormRow label="Hugging Face token" help="Use a read-only Hugging Face token. Shared by speaker diarization and gated sound-effects downloads after accepting each model’s access terms. Saved securely in the system credential store, excluded from projects and logs. Leave empty to keep the current token.">
      <Input type="password" autoComplete="off" spellCheck={false} aria-label="Hugging Face token" placeholder={t.status?.tokenConfigured ? "Token configured · enter to replace" : "hf_…"} value={token} disabled={working || t.busy} onChange={event => setToken(event.target.value)} />
    </FormRow>
    <div className="catalog-package-actions">
      <SecondaryButton className="danger-action" disabled={working || t.busy || !t.status?.tokenConfigured} onClick={() => void credential(t.clearHuggingFaceToken)}>Remove token</SecondaryButton>
      <PrimaryButton disabled={working || t.busy || !token.trim()} onClick={() => void credential(() => t.saveHuggingFaceToken(token, true))}>Save token</PrimaryButton>
    </div>
    <p role="status">{t.status?.tokenConfigured ? t.status.tokenPersistent ? "Token stored securely" : "Token available for this session" : "No token configured"}</p>
    {t.status?.credentialError && !t.status.tokenConfigured && <p role="status">{t.status.credentialError}</p>}
    {error && <p role="alert">{error}</p>}

  </section>;
}
