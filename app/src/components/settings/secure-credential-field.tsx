import { useState } from "react";
import { FormRow, PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pencil } from "lucide-react";

type SecureCredentialFieldProps = {
  label: string;
  help: string;
  placeholder: string;
  configured: boolean;
  hint?: string | null;
  message: string;
  credentialError?: string | null;
  disabled?: boolean;
  saveLabel?: string;
  removeLabel?: string;
  onSave: (value: string) => Promise<void>;
  onRemove: () => Promise<void>;
};

export function SecureCredentialField({
  label, help, placeholder, configured, hint, message, credentialError, disabled,
  saveLabel = "Save token", removeLabel = "Remove token", onSave, onRemove,
}: SecureCredentialFieldProps) {
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const busy = working || disabled;

  function reset() {
    setEditing(false);
    setValue("");
    setError("");
  }

  async function change(action: () => Promise<void>) {
    setWorking(true);
    setError("");
    try {
      await action();
      reset();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setWorking(false);
    }
  }

  return <section className="settings-shared-credential" aria-label={label + " settings"}>
    <FormRow label={label} help={help}>
      {configured && !editing ? <div className="settings-token-hint">
        <code aria-label={label + " masked hint"}>{hint || "••••••••"}</code>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${label}`}
          disabled={busy} onClick={() => setEditing(true)}><Pencil aria-hidden="true" /></Button>
      </div> : <Input type="password" autoComplete="off" spellCheck={false} aria-label={label}
        placeholder={placeholder} value={value} disabled={busy}
        onChange={event => setValue(event.target.value)} />}
    </FormRow>
    <div className="catalog-package-actions">
      <SecondaryButton className="danger-action" disabled={busy || !configured}
        onClick={() => void change(onRemove)}>{removeLabel}</SecondaryButton>
      {editing && <SecondaryButton disabled={busy} onClick={reset}>Cancel</SecondaryButton>}
      {(!configured || editing) && <PrimaryButton disabled={busy || !value.trim()}
        onClick={() => void change(() => onSave(value))}>{saveLabel}</PrimaryButton>}
    </div>
    <p role="status">{message}</p>
    {credentialError && <p role="status">{credentialError}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
