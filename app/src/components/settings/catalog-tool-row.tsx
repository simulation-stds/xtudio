import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Settings2 } from "lucide-react";
import { SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import type { ToolKey } from "@/hooks/use-tool-state";
import { ToolCheckContext } from "./tool-check-context";

export const CatalogNavigation = createContext<{
  selected: string;
  open: (id: string, storageKey?: string) => void;
  outlet: HTMLElement | null;
  openRuntime: (tab: "environments" | "gpu", resource?: string) => void;
} | null>(null);

type CatalogRowProps = {
  title: string;
  description: string;
  storageKey?: string;
  detailDescription?: string;
  installed: boolean;
  status: string;
  fact?: string;
  updateAvailable?: boolean;
  secondaryActions?: ReactNode;
  primaryActions?: ReactNode;
  action?: string;
  disabled?: boolean;
  onAction?: () => void;
  expanded?: boolean;
  onToggle?: () => void;
  children: ReactNode;
};

function UpdateDot() {
  return <span className="catalog-update-dot" title="Update available"><span className="sr-only">Update available</span></span>;
}

export function CatalogRow({ title, description, detailDescription, storageKey, fact, installed, status, updateAvailable, secondaryActions, primaryActions, action, disabled, onAction, expanded, onToggle, children }: CatalogRowProps) {
  const id = useId();
  const navigation = useContext(CatalogNavigation);
  const [localOpen, setLocalOpen] = useState(false);
  const open = navigation ? navigation.selected === title : expanded ?? localOpen;
  const details = open && <section className="catalog-package" id={id} aria-label={title + " settings"}>
    <header><h2 tabIndex={-1}>{title}</h2><p>{detailDescription || description}</p></header>
    <span className="catalog-tool-status" data-installed={installed} role="status">{status}</span>
    {children}
    {(secondaryActions || action || primaryActions) && <div className="catalog-package-actions">
      {secondaryActions}
      {action && <SecondaryButton type="button" disabled={disabled} onClick={onAction}>{action}</SecondaryButton>}
      {primaryActions}
    </div>}
  </section>;
  return <div>
    <div className="catalog-tool-row">
      <div><h3>{title}{updateAvailable && <UpdateDot />}</h3><small>{description}</small>{fact && <code>{fact}</code>}</div>
      <span className="catalog-tool-status" data-installed={installed}>{status}</span>
      <Button type="button" variant="ghost" size="icon" aria-label={`Manage ${title}`} title={`Manage ${title}`}
        aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={navigation ? () => navigation.open(title, storageKey) : onToggle ?? (() => setLocalOpen(!open))}><Settings2 /></Button>
    </div>
    {details && (navigation?.outlet ? createPortal(details, navigation.outlet) : details)}
  </div>;
}

export function CatalogToolRow({ tool, title, description, installed, busy, expanded, onToggle, onInstall, children, updateAvailable, fact, customSetup, detailDescription, secondaryActions, primaryActions }: {
  tool: ToolKey; title: string; description: string; installed: boolean; busy: boolean;
  expanded?: boolean; onToggle?: () => void; onInstall: () => void; children: ReactNode; updateAvailable?: boolean; fact?: string; customSetup?: boolean; detailDescription?: string;
  secondaryActions?: ReactNode; primaryActions?: ReactNode;
}) {
  const check = useContext(ToolCheckContext);
  const state = check?.checks[tool];
  const pending = state === "checking";
  const checked = state === "checked";
  const install = checked && (!installed || updateAvailable);
  const status = busy ? "Working…" : pending ? "Checking…" : state === "failed" ? "Check failed"
    : !checked ? "Not checked yet" : !installed ? "Not installed" : "Installed";
  const action = install ? installed ? "Update" : "Install" : state === "failed" ? "Retry check" : "Check installation";
  return <CatalogRow title={title} description={description} detailDescription={detailDescription} storageKey={tool === "conda" ? "miniforge" : tool} installed={checked && installed} status={status} secondaryActions={secondaryActions} primaryActions={primaryActions} action={customSetup && install ? undefined : action} fact={fact} updateAvailable={checked && installed && updateAvailable}
    disabled={busy || pending} onAction={install ? onInstall : () => check?.retry(tool)} expanded={expanded} onToggle={onToggle}>{children}</CatalogRow>;
}

export function CatalogFamily({ value, title, description, count, children, updateAvailable }: {
  value: string; title: string; description: string; count: string; children: ReactNode; updateAvailable?: boolean;
}) {
  return <AccordionItem value={value} className="catalog-family">
    <AccordionTrigger className="catalog-family-trigger">
      <span><strong>{title}{updateAvailable && <UpdateDot />}</strong><small>{description}</small></span><code>{count}</code>
    </AccordionTrigger>
    <AccordionContent className="catalog-family-members">{children}</AccordionContent>
  </AccordionItem>;
}
