import { Box, Folder } from "lucide-react";

export function SettingsPath({ path, label, model = false, showLabel = false }: {
  path?: string | null;
  label: string;
  model?: boolean;
  showLabel?: boolean;
}) {
  if (!path) return null;
  const Icon = model ? Box : Folder;
  return <div className="settings-path">
    <Icon aria-hidden="true" />
    <div>{showLabel && <span>{label}</span>}
      <code aria-label={label} title={path}>{path}</code>
    </div>
  </div>;
}
