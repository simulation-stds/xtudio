import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { FieldLabel, FormRow, PrimaryButton, SecondaryButton, SwitchRow } from "@/components/app-controls";
import { Input } from "@/components/ui/input";
import type { Transcription } from "@/hooks/use-transcription";

export function HuggingFaceSettings({ tools: t }: { tools: Transcription }) {
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  async function credential(action: () => Promise<void>) {
    setWorking(true); setError("");
    try { await action(); setToken(""); }
    catch (failure) { setError(String(failure)); }
    finally { setWorking(false); }
  }
  return <section className="settings-shared-credential" aria-label="Hugging Face access">
    <h3><FieldLabel help="One shared read token for speaker diarization and gated sound-effects models. Each model still requires acceptance of its own access terms.">Hugging Face access</FieldLabel></h3>
    <p>Used by speaker detection and Stable Audio. Accept each model’s conditions before setup.</p>
    <FormRow label="Hugging Face token" help="Kept out of projects and logs. Leave this field empty to retain the configured token.">
      <Input type="password" autoComplete="off" spellCheck={false} aria-label="Hugging Face token" placeholder={t.status?.tokenConfigured ? "Token configured · enter to replace" : "hf_…"} value={token} disabled={working || t.busy} onChange={event => setToken(event.target.value)} />
    </FormRow>
    <SwitchRow checked={remember} onCheckedChange={setRemember} help="Use the system credential store; otherwise keep the token for this app session.">Remember securely on this computer</SwitchRow>
    <div className="catalog-package-actions">
      <SecondaryButton className="danger-action" disabled={working || t.busy || !t.status?.tokenConfigured} onClick={() => void credential(t.clearHuggingFaceToken)}>Remove token</SecondaryButton>
      <PrimaryButton disabled={working || t.busy || !token.trim()} onClick={() => void credential(() => t.saveHuggingFaceToken(token, remember))}>Save token</PrimaryButton>
    </div>
    <p role="status">{t.status?.tokenConfigured ? t.status.tokenPersistent ? "Token stored securely" : "Token available for this session" : "No token configured"}</p>
    {t.status?.credentialError && !t.status.tokenConfigured && <p role="status">{t.status.credentialError}</p>}
    {error && <p role="alert">{error}</p>}
    <SecondaryButton onClick={() => void openUrl("https://huggingface.co/settings/tokens").catch(() => setError("Could not open Hugging Face token settings."))}>Get a read token</SecondaryButton>
  </section>;
}
