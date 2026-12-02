import type { DragEvent, ReactNode, Ref } from "react";
import { DropdownMenu } from "radix-ui";
import { FormRow, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { aspectRatiosForOrientation, type GenerativeAspectOrientation } from "@/lib/generative-sizing";
import { ArrowUp, ChevronDown, Crop, ImagePlus, Info, RectangleHorizontal, RectangleVertical, Square, X } from "lucide-react";

export type GenerativeReferenceItem = {
  id: string;
  path: string;
  name: string;
  src: string;
};

export function GenerationSummary({ prompt, references, model }: { prompt: string; references: string[]; model: string }) {
  return (
    <dl className="generation-summary">
      <div><dt>Prompt</dt><dd>{prompt}</dd></div>
      <div><dt>References</dt><dd>{references.length ? references.join(", ") : "No reference images"}</dd></div>
      <div><dt>Model</dt><dd>{model}</dd></div>
    </dl>
  );
}

type GenerativeSizeControlsProps = {
  orientation: GenerativeAspectOrientation;
  aspectRatio: string;
  width: string;
  height: string;
  onSetOrientation: (value: GenerativeAspectOrientation) => void;
  onSetAspectRatio: (value: string) => void;
  onSetWidth: (value: string) => void;
};

export function GenerativeSizeControls({
  orientation,
  aspectRatio,
  width,
  height,
  onSetOrientation,
  onSetAspectRatio,
  onSetWidth,
}: GenerativeSizeControlsProps) {
  const ratios = aspectRatiosForOrientation(orientation);

  function updateOrientation(next: GenerativeAspectOrientation) {
    onSetOrientation(next);
    const nextRatios = aspectRatiosForOrientation(next);
    if (!nextRatios.some((ratio) => ratio.value === aspectRatio)) {
      onSetAspectRatio(nextRatios[0]?.value || "1:1");
    }
  }

  return (
    <div className="settings-grid">
      <div className="dither-mode-switch" role="radiogroup" aria-label="Image direction">
        <Button type="button" className={orientation === "horizontal" ? "active" : ""} onClick={() => updateOrientation("horizontal")} aria-pressed={orientation === "horizontal"}>
          <RectangleHorizontal className="app-icon" />
          Horizontal
        </Button>
        <Button type="button" className={orientation === "vertical" ? "active" : ""} onClick={() => updateOrientation("vertical")} aria-pressed={orientation === "vertical"}>
          <RectangleVertical className="app-icon" />
          Vertical
        </Button>
      </div>

      <FormRow label="Aspect ratio" help="Choose the image shape. Square is available in both directions.">
        <div className="ratio-options generative-ratio-options" role="radiogroup" aria-label="Aspect ratio">
          {ratios.map((item) => (
            <Button
              key={item.value}
              type="button"
              className={aspectRatio === item.value ? "active" : ""}
              onClick={() => onSetAspectRatio(item.value)}
              aria-label={item.label}
              aria-pressed={aspectRatio === item.value}
            >
              <Crop className="app-icon" />
              {item.label}
            </Button>
          ))}
        </div>
      </FormRow>

      <FormRow label="Width" help="Output width in pixels. Height updates automatically from the selected shape.">
        <Input type="number" min="256" max="2048" step="16" value={width} onChange={(event) => onSetWidth(event.currentTarget.value)} />
      </FormRow>
      <p className="settings-note">Height auto: {height}px</p>
    </div>
  );
}

type GenerativePromptBoxProps = {
  prompt: string;
  placeholder?: string;
  submitTitle?: string;
  isRunning: boolean;
  disabled?: boolean;
  modelPicker: ReactNode;
  attachments?: {
    references: GenerativeReferenceItem[];
    onChoose: () => void;
    onRemove: (id: string) => void;
    onDrop?: (event: DragEvent<HTMLFormElement>) => void;
    dropTarget?: Ref<HTMLFormElement>;
    dragging?: boolean;
    atLimit?: boolean;
    chooseLabel?: string;
    help: string;
  };
  onPromptChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

export function ModelPicker({ value, options, onChange, disabled }: {
  value: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  const label = options.find(option => option.value === value)?.label || "Choose model";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <SecondaryButton type="button" className="generation-model-trigger" aria-label={`Model: ${label}`} disabled={disabled}>
          {label}<ChevronDown aria-hidden="true" />
        </SecondaryButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="generation-model-menu" side="top" align="end" sideOffset={8}>
          <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
            {options.map(option => <DropdownMenu.RadioItem key={option.value} value={option.value}>{option.label}</DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function GenerativePromptBox({
  prompt,
  placeholder = "Describe the image you want to create...",
  submitTitle = "Generate image",
  isRunning,
  disabled,
  modelPicker,
  attachments,
  onPromptChange,
  onSubmit,
  onCancel,
}: GenerativePromptBoxProps) {
  return (
    <form
      ref={attachments?.dropTarget}
      className="generative-prompt-box"
      data-dragging={attachments?.dragging || undefined}
      onDragOver={attachments ? event => event.preventDefault() : undefined}
      onDrop={attachments ? event => {
        event.preventDefault();
        if (!isRunning && !attachments.atLimit) attachments.onDrop?.(event);
      } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (isRunning) {
          onCancel();
        } else if (!disabled && prompt.trim()) {
          onSubmit();
        }
      }}
    >
      {!!attachments?.references.length && (
        <TooltipProvider delayDuration={350}>
          <ul className="generation-attachments" aria-label="Reference images">
            {attachments.references.map((reference, index) => (
              <li key={reference.id} className="generation-attachment">
                <img src={reference.src} alt={reference.name} />
                <code>@image{index + 1}</code>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="secondary" size="icon-xs" className="generation-attachment-remove"
                      disabled={isRunning} aria-label={`Remove ${reference.name}`} onClick={() => attachments.onRemove(reference.id)}>
                      <X aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent sideOffset={6}>Remove reference</TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ul>
        </TooltipProvider>
      )}
      <textarea
        aria-label="Generation prompt"
        value={prompt}
        placeholder={placeholder}
        onChange={(event) => onPromptChange(event.currentTarget.value)}
        rows={3}
        disabled={isRunning} />
      <div className="generative-prompt-actions">
        <div className="generation-attachment-actions">
          {attachments && (
            <TooltipProvider delayDuration={350}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" disabled={isRunning || attachments.atLimit}
                    aria-label={attachments.chooseLabel || "Add reference image"} onClick={attachments.onChoose}>
                    <ImagePlus aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{attachments.chooseLabel || "Add reference image"}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label="About reference images"><Info aria-hidden="true" /></Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{attachments.help}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
        {modelPicker}
        {isRunning ? (
          <SecondaryButton type="submit" className="generative-send-button" aria-label="Cancel generation" title="Cancel generation">
            <Square className="app-icon" />
          </SecondaryButton>
        ) : (
          <Button type="submit" className="generative-send-button" disabled={disabled || !prompt.trim()} aria-label={submitTitle} title={submitTitle}>
            <ArrowUp className="app-icon" />
          </Button>
        )}
      </div>
    </form>
  );
}
