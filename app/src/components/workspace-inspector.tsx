import { useContext, useId, useState, type ReactNode } from "react";
import { outputFileName, outputNameStem, savedOutputExtension } from "@/lib/output-filename";
import { Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FormRow, InfoIconsVisibility } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function WorkspaceInspector({ title, description, children, actions, status, fileName, onFileNameChange, fileNameLocked, fileExtension, statusAfterFileName, hideFileName }: {
  title: string;
  description?: string;
  children: ReactNode;
  fileName: string;
  fileExtension: string;
  onFileNameChange: (value: string) => void;
  fileNameLocked?: boolean;
  actions?: ReactNode;
  status?: ReactNode;
  statusAfterFileName?: boolean;
  hideFileName?: boolean;
}) {
  const [hoveringInfo, setHoveringInfo] = useState(false);
  const titleId = useId();
  const formatId = useId();
  const extension = fileNameLocked ? savedOutputExtension(fileName) ?? fileExtension : fileExtension;
  const showInfo = useContext(InfoIconsVisibility);
  return (
    <aside className="sidebar workspace-inspector" aria-labelledby={titleId}>
      <div className="workspace-inspector-heading">
        <h2 id={titleId}>{title}</h2>
        {description && showInfo && (
          <Tooltip open={hoveringInfo}>
            <TooltipTrigger asChild>
              <Button className="workspace-inspector-help" type="button" size="icon" variant="ghost"
                aria-label={`About ${title}`} onPointerEnter={() => setHoveringInfo(true)} onPointerLeave={() => setHoveringInfo(false)}>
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
        {!hideFileName && <FormRow label="File name" help="Choose the output file name. The selected export format determines its extension.">
          <div className="output-filename">
            <Input value={outputNameStem(fileName)} readOnly={fileNameLocked} placeholder="Enter file name"
              aria-label="File name" aria-describedby={formatId} spellCheck={false}
              onChange={event => onFileNameChange(outputFileName(event.currentTarget.value, fileExtension.split(" + ")[0]))} />
            <span id={formatId} className="output-filename-format" title="Format is set by the export options">{extension}</span>
          </div>
        </FormRow>}
        {statusAfterFileName && status}
        {actions && <div className="workspace-inspector-actions">{actions}</div>}
      </div>
    </aside>
  );
}
