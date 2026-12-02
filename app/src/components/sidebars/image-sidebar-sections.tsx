import type { DragEvent } from "react";
import { PrimaryButton } from "@/components/app-controls";
import type { GenerativeReferenceItem } from "@/components/generative-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FolderOpen, Image, Trash2 } from "lucide-react";

export function ImageReferenceDropZone({
  disabled,
  references = [],
  onDrop,
  onChooseInputImage,
  onRemoveReference,
}: {
  disabled?: boolean;
  references?: GenerativeReferenceItem[];
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onChooseInputImage: () => void;
  onRemoveReference?: (id: string) => void;
}) {
  return (
    <section
      className="drop-zone"
      onDrop={(event) => {
        if (disabled) {
          event.preventDefault();
          return;
        }
        onDrop(event);
      }}
      onDragOver={(event) => event.preventDefault()}
    >
      {references.length > 0 ? (
        <TooltipProvider>
          <div className="drop-reference-grid" aria-label="Reference images">
            {references.map((reference, index) => (
              <div className="drop-reference-thumb" key={reference.id} title={reference.name}>
                <img src={reference.src} alt="" />
                <Badge className="drop-reference-index">{index + 1}</Badge>
                {onRemoveReference && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon-xs"
                        className="drop-reference-remove"
                        disabled={disabled}
                        onClick={(event) => {
                          event.stopPropagation();
                          onRemoveReference(reference.id);
                        }}
                        aria-label={`Remove ${reference.name}`}
                      >
                        <Trash2 className="app-icon" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Remove reference</TooltipContent>
                  </Tooltip>
                )}
              </div>
            ))}
          </div>
        </TooltipProvider>
      ) : (
        <Image className="app-icon" />
      )}
      <strong>Reference images</strong>
      <p>{references.length ? `${references.length}/4 selected` : "Drop up to 4 images here or browse for files."}</p>
      <PrimaryButton type="button" disabled={disabled} onClick={onChooseInputImage}>
        <FolderOpen className="app-icon" />
        Browse images
      </PrimaryButton>
    </section>
  );
}
