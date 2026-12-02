import { useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Button } from "@/components/ui/button";
import { fileName } from "@/lib/media-utils";

export function SavedOutputAlert({ path, title = "Export saved", description = "Your file is available in the output folder." }: {
  path: string;
  title?: string;
  description?: string;
}) {
  const [revealFailed, setRevealFailed] = useState(false);

  return (
    <SidebarAlert severity="success" title={title} detail={fileName(path)}
      actions={<Button type="button" onClick={async () => {
        setRevealFailed(false);
        try {
          await revealItemInDir(path);
        } catch {
          setRevealFailed(true);
        }
      }}>Show in folder</Button>}>
      <p>{description}</p>
      {revealFailed && <p role="alert">Could not open the output folder.</p>}
    </SidebarAlert>
  );
}
