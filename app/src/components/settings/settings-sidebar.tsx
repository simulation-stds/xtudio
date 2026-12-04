import { Box, FolderOpen, Info, Monitor, SlidersHorizontal, Terminal, Type } from "lucide-react";
import { Button } from "@/components/ui/button";

const sections = {
  interface: { label: "Preferences", icon: SlidersHorizontal },
  folders: { label: "Folders", icon: FolderOpen },
  devices: { label: "Devices", icon: Monitor },
  catalog: { label: "Tool catalog", icon: Box },
  fonts: { label: "Fonts", icon: Type },
  runtimes: { label: "Runtimes", icon: Terminal },
  about: { label: "About", icon: Info },
};

export type SettingsSection = keyof typeof sections;

export function SettingsSidebar({ current, onSelect }: {
  current: SettingsSection;
  onSelect: (section: SettingsSection) => void;
}) {
  return (
    <nav className="settings-sidebar" aria-label="Settings sections">
      {(Object.keys(sections) as SettingsSection[]).map(section => {
        const { label, icon: Icon } = sections[section];
        return (
          <Button key={section} type="button" variant="ghost" aria-current={current === section ? "page" : undefined}
            onClick={() => onSelect(section)}>
            <Icon aria-hidden="true" />{label}
          </Button>
        );
      })}
    </nav>
  );
}
