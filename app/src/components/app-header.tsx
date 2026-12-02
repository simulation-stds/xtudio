import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown, Settings, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { workspaceTool, workspaceTools } from "@/lib/workspace-tools";
import type { ToolCategory } from "@/lib/app-options";
import xtudioMark from "@/assets/xtudio.svg";
import xtudioWordmark from "@/assets/xtudio-wordmark.svg";

type AppHeaderProps = {
  appVersion: string;
  toolCategory: ToolCategory;
  activeActions: Record<ToolCategory, string>;
  busyImage: boolean;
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
  busyImage,
  allServicesAvailable,
  toolsChecked,
  onChooseTool,
  onOpenSettings,
}: AppHeaderProps) {
  const [catalog, setCatalog] = useState<ToolCategory | null>(null);
  const [openMenu, setOpenMenu] = useState<ToolCategory | null>(null);
  const current = (category: ToolCategory) => workspaceTool(category, activeActions[category])?.id;
  const locked = (category: ToolCategory, id: string) => category === "image" && busyImage && id !== current(category);
  const toolsStatus = !toolsChecked ? "Tools checked on demand" : allServicesAvailable ? "All services available" : "Setup needed";

  function choose(category: ToolCategory, id: string) {
    const action = category === "video" && id === "wan22_generate" && activeActions.video === "wan21_generate"
      ? "wan21_generate"
      : id;
    onChooseTool(category, action);
    setOpenMenu(null);
    setCatalog(null);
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
                    <DropdownMenu.Item className="workspace-menu-browse" onSelect={() => setCatalog(category)}>
                      Browse all tools
                    </DropdownMenu.Item>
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
                            {tools.map(tool => (
                              <DropdownMenu.Item key={tool.id} className="workspace-menu-item"
                                data-current={toolCategory === category && current(category) === tool.id}
                                disabled={locked(category, tool.id)}
                                onSelect={() => choose(category, tool.id)}>
                                {tool.label}
                              </DropdownMenu.Item>
                            ))}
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
      <Dialog open={catalog !== null} onOpenChange={open => { if (!open) setCatalog(null); }}>
        {catalog && (
          <DialogContent className="workspace-catalog">
            <DialogHeader>
              <DialogTitle>{workspaceTools[catalog].label} tools</DialogTitle>
              <DialogDescription>Choose what you want to do in the {workspaceTools[catalog].label} workspace.</DialogDescription>
            </DialogHeader>
            <div className="workspace-catalog-list">
              {workspaceTools[catalog].columns.flat().map(({ label, icon: GroupIcon, tools }) => (
                <section key={label}>
                  <h3 className="workspace-menu-label"><GroupIcon aria-hidden="true" /> {label}</h3>
                  {tools.map(tool => (
                    <button className="workspace-catalog-tool" type="button" key={tool.id}
                      disabled={locked(catalog, tool.id)} onClick={() => choose(catalog, tool.id)}>
                      <span>
                        <strong>{tool.label}</strong>
                        <small>{tool.description}</small>
                      </span>
                      {toolCategory === catalog && current(catalog) === tool.id && <Check aria-label="Current tool" />}
                    </button>
                  ))}
                </section>
              ))}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </header>
  );
}
