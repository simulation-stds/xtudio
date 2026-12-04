import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { ChevronDown, Settings, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { faceFusionUnavailable, faceFusionUnavailableMessage, workspaceTool, workspaceTools } from "@/lib/workspace-tools";
import type { ToolCategory } from "@/lib/app-options";
import xtudioMark from "@/assets/xtudio.svg";
import xtudioWordmark from "@/assets/xtudio-wordmark.svg";

type AppHeaderProps = {
  appVersion: string;
  toolCategory: ToolCategory;
  activeActions: Record<ToolCategory, string>;
  allServicesAvailable: boolean;
  toolsChecked: boolean;
  onChooseTool: (category: ToolCategory, action: string) => void;
  onOpenSettings: () => void;
};

const categories: ToolCategory[] = ["video", "image", "audio"];

export function AppHeader({
  appVersion,
  toolCategory,
  activeActions,
  allServicesAvailable,
  toolsChecked,
  onChooseTool,
  onOpenSettings,
}: AppHeaderProps) {
  const [openMenu, setOpenMenu] = useState<ToolCategory | null>(null);
  const current = (category: ToolCategory) => workspaceTool(category, activeActions[category])?.id;
  const toolsStatus = !toolsChecked ? "Tools checked on demand" : allServicesAvailable ? "All services available" : "Setup needed";

  function choose(category: ToolCategory, id: string) {
    const action = category === "video" && id === "wan22_generate" && activeActions.video === "wan21_generate"
      ? "wan21_generate"
      : id;
    onChooseTool(category, action);
    setOpenMenu(null);
  }

  return (
    <header className="topbar">
      <div className="brand-lockup" title={`Xtudio ${appVersion}`}>
        <img className="brand-mark" src={xtudioMark} alt="" />
        <img className="brand-wordmark" src={xtudioWordmark} alt="Xtudio" />
      </div>
      <nav className="tool-switcher" aria-label="Workspaces">
        {categories.map(category => {
          const menu = workspaceTools[category];
          const WorkspaceIcon = menu.icon;
          return (
            <DropdownMenu.Root key={category} modal={false} open={openMenu === category}
              onOpenChange={open => setOpenMenu(previous => open ? category : previous === category ? null : previous)}>
              <DropdownMenu.Trigger asChild>
                <Button type="button" variant="ghost" className="workspace-tab"
                  aria-current={toolCategory === category ? "page" : undefined}>
                  <WorkspaceIcon aria-hidden="true" />
                  {menu.label}
                  <ChevronDown className="workspace-chevron" aria-hidden="true" />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content aria-label={`${menu.label} tools`} className="workspace-menu"
                  sideOffset={10} collisionPadding={16} loop>
                  <div className="workspace-menu-heading">
                    <span>{menu.label} tools</span>
                    <DropdownMenu.Item className="workspace-menu-close" aria-label="Close tool menu">
                      <X aria-hidden="true" />
                    </DropdownMenu.Item>
                  </div>
                  <div className={`workspace-menu-columns workspace-menu-columns-${menu.columns.length}`}>
                    {menu.columns.map(column => (
                      <div className="workspace-menu-column" key={column[0].label}>
                        {column.map(({ label, icon: GroupIcon, tools }) => (
                          <DropdownMenu.Group key={label}>
                            <DropdownMenu.Label className="workspace-menu-label">
                              <GroupIcon aria-hidden="true" /> {label}
                            </DropdownMenu.Label>
                            {tools.map(tool => {
                              const unavailable = tool.id === "facefusion" && faceFusionUnavailable();
                              return <DropdownMenu.Item key={tool.id} className="workspace-menu-item"
                                disabled={unavailable}
                                data-current={toolCategory === category && current(category) === tool.id}
                                onSelect={() => choose(category, tool.id)}>
                                <span>{tool.label}</span>
                                {unavailable && <small className="workspace-menu-availability">{faceFusionUnavailableMessage}</small>}
                              </DropdownMenu.Item>;
                            })}
                          </DropdownMenu.Group>
                        ))}
                      </div>
                    ))}
                  </div>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          );
        })}
      </nav>
      <div className="status-row">
        <Button type="button" variant="ghost" size="icon" title={toolsStatus}
          aria-label="Settings" onClick={onOpenSettings}>
          <Settings aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
