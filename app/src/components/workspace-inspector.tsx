import { useContext, useId, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FormRow, InfoIconsVisibility } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function WorkspaceInspector({ title, description, children, actions, status, fileName, onFileNameChange, fileNameLocked, statusAfterFileName }: {
  title: string;
  description?: string;
  children: ReactNode;
  fileName: string;
  onFileNameChange: (value: string) => void;
  fileNameLocked?: boolean;
  actions?: ReactNode;
  status?: ReactNode;
  statusAfterFileName?: boolean;
}) {
  const titleId = useId();
  const showInfo = useContext(InfoIconsVisibility);
  return (
    <aside className="sidebar workspace-inspector" aria-labelledby={titleId}>
      <div className="workspace-inspector-heading">
        <h2 id={titleId}>{title}</h2>
        {description && showInfo && (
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
      <div className="workspace-inspector-footer">
        {!statusAfterFileName && status}
        <FormRow label="File name">
          <Input value={fileName} readOnly={fileNameLocked} placeholder="Output file name"
            onChange={event => onFileNameChange(event.currentTarget.value)} />
        </FormRow>
        {statusAfterFileName && status}
        {actions && <div className="workspace-inspector-actions">{actions}</div>}
      </div>
    </aside>
  );
}
