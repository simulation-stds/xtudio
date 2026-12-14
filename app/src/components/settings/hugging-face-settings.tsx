import { useEffect } from "react";
import { SecureCredentialField } from "./secure-credential-field";
import type { Transcription } from "@/hooks/use-transcription";

export function HuggingFaceSettings({ tools: t }: { tools: Transcription }) {
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  const status = t.status;
  return <SecureCredentialField
    label="Hugging Face token"
    help="Use a read-only Hugging Face token. Shared by speaker diarization and gated sound-effects downloads after accepting each model’s access terms. Saved securely in the system credential store, excluded from projects and logs. Leave empty to keep the current token."
    placeholder="hf_…"
    configured={Boolean(status?.tokenConfigured)}
    hint={status?.tokenHint}
    message={status?.tokenConfigured ? status.tokenPersistent ? "Token stored securely" : "Token available for this session" : "No token configured"}
    credentialError={!status?.tokenConfigured ? status?.credentialError : null}
    disabled={t.busy}
    onSave={value => t.saveHuggingFaceToken(value, true)}
    onRemove={t.clearHuggingFaceToken}
  />;
}
