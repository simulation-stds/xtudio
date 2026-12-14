import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { SecureCredentialField } from "./secure-credential-field";

type DeepSeekStatus = {
  configured: boolean;
  hint: string | null;
  credentialError: string | null;
};

export function DeepSeekSettings() {
  const [status, setStatus] = useState<DeepSeekStatus>();
  const [readError, setReadError] = useState("");
  useEffect(() => {
    let active = true;
    void invoke<DeepSeekStatus>("deepseek_key_status")
      .then(result => { if (active) setStatus(result); })
      .catch(error => { if (active) setReadError(String(error)); });
    return () => { active = false; };
  }, []);

  async function update(command: "save_deepseek_key" | "remove_deepseek_key", key?: string) {
    setStatus(await invoke<DeepSeekStatus>(command, key === undefined ? undefined : { key }));
    setReadError("");
  }

  return <SecureCredentialField
    label="DeepSeek API key"
    help="Saving a key enables DeepSeek Flash for audio translation. The transcript and surrounding text are sent to DeepSeek. Audio stays on this device. Remove the key to translate locally with Qwen 4B."
    placeholder="sk-…"
    configured={Boolean(status?.configured)}
    hint={status?.hint}
    message={status?.configured ? "DeepSeek Flash selected" : status || readError ? "Local Qwen 4B selected" : "Checking translation settings…"}
    credentialError={status?.credentialError || readError}
    disabled={!status && !readError}
    saveLabel="Save key"
    removeLabel="Remove key"
    onSave={key => update("save_deepseek_key", key)}
    onRemove={() => update("remove_deepseek_key")}
  />;
}
