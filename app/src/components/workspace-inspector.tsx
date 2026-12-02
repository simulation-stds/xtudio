import { useId, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function WorkspaceInspector({ title, description, children, actions, status }: {
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  status?: ReactNode;
}) {
  const titleId = useId();
  return (
    <aside className="sidebar workspace-inspector" aria-labelledby={titleId}>
      <div className="workspace-inspector-heading">
        <h2 id={titleId}>{title}</h2>
        {description && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button className="workspace-inspector-help" type="button" size="icon" variant="ghost"
                aria-label={`About ${title}`}>
                <Info aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-64">{description}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="workspace-inspector-settings">{children}</div>
      {(actions || status) && (
        <div className="workspace-inspector-footer">
          {actions && <div className="workspace-inspector-actions">{actions}</div>}
          {status}
        </div>
      )}
    </aside>
  );
}
