import type { DragEvent, ReactNode, Ref } from "react";
import { DropdownMenu } from "radix-ui";
import { AspectRatioControl, FieldLabel, FormRow, SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { generativeAspectRatios } from "@/lib/generative-sizing";
import { ArrowUp, ChevronDown, ImagePlus, Info, Square, Trash2 } from "lucide-react";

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

export function VideoOrientationControl({ value, onChange, help }: {
  value: string;
  onChange: (orientation: string) => void;
  help: string;
}) {
  return (
    <fieldset className="generation-orientation">
      <legend><FieldLabel help={help}>Orientation</FieldLabel></legend>
      <div>
        {["horizontal", "vertical"].map(option => (
          <Button key={option} type="button" variant="ghost" aria-pressed={option === value} onClick={() => onChange(option)}>
            {option === "horizontal" ? "Horizontal" : "Vertical"}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

type GenerativeSizeControlsProps = {
  aspectRatio: string;
  width: string;
  height: string;
  onSetAspectRatio: (value: string) => void;
  onSetWidth: (value: string) => void;
};

export function GenerativeSizeControls({
  aspectRatio,
  width,
  height,
  onSetAspectRatio,
  onSetWidth,
}: GenerativeSizeControlsProps) {
  return (
    <div className="settings-grid">
      <AspectRatioControl value={aspectRatio} onChange={onSetAspectRatio} options={generativeAspectRatios}
        help="Choose the output shape. Height updates to match the width." />

      <FormRow label="Width" help="Output width in pixels. Height updates automatically from the selected shape.">
        <Input type="number" min="256" max="2048" step="16" value={width} onChange={(event) => onSetWidth(event.currentTarget.value)} />
      </FormRow>
      {aspectRatio !== "1:1" && <p className="settings-note">Height <code>{height} px</code></p>}
    </div>
  );
}

type GenerativePromptBoxProps = {
  prompt: string;
  placeholder?: string;
  promptReadOnly?: boolean;
  promptLabel?: string;
  promptContent?: ReactNode;
  submitTitle?: string;
  submitText?: string;
  hideSubmit?: boolean;
  allowEmptyPrompt?: boolean;
  isRunning: boolean;
  disabled?: boolean;
  modelPicker: ReactNode;
  utilities?: ReactNode;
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

export function ModelPicker({ value, options, onChange, disabled, onManage }: {
  value: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
  onManage?: () => void;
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
          {onManage && <DropdownMenu.Item onSelect={onManage}>Manage model…</DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function GenerativePromptBox({
  prompt,
  placeholder = "Describe the image you want to create...",
  promptReadOnly = false,
  promptLabel = "Generation prompt",
  promptContent,
  submitTitle = "Generate image",
  submitText,
  hideSubmit = false,
  allowEmptyPrompt = false,
  isRunning,
  disabled,
  modelPicker,
  attachments,
  utilities,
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
        } else if (!hideSubmit && !disabled && (allowEmptyPrompt || prompt.trim())) {
          onSubmit();
        }
      }}
    >
      {!!attachments?.references.length && (
        <TooltipProvider delayDuration={350}>
          <ul className="generation-attachments" aria-label="Reference images">
            {attachments.references.map((reference, index) => (
              <Tooltip key={reference.id}>
                <TooltipTrigger asChild>
                  <li className="generation-attachment">
                    <img src={reference.src} alt={reference.name} />
                    <code>@image{index + 1}</code>
                    <Button type="button" variant="secondary" size="icon-xs" className="generation-attachment-remove"
                      disabled={isRunning} aria-label={`Remove ${reference.name}`} onClick={() => attachments.onRemove(reference.id)}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{reference.name}</TooltipContent>
              </Tooltip>
            ))}
          </ul>
        </TooltipProvider>
      )}
      {promptContent !== undefined ? promptContent : <textarea
        aria-label={promptLabel}
        readOnly={promptReadOnly}
        value={prompt}
        placeholder={placeholder}
        onChange={(event) => onPromptChange(event.currentTarget.value)}
        rows={3}
        disabled={isRunning} />}
      <div className="generative-prompt-actions">
        <div className="generation-attachment-actions">
          {utilities}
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
        ) : !hideSubmit && (
          <Button type="submit" className={submitText ? "generative-send-button generative-process-button" : "generative-send-button"} disabled={disabled || (!allowEmptyPrompt && !prompt.trim())} aria-label={submitTitle} title={submitTitle}>
            {submitText || <ArrowUp className="app-icon" />}
          </Button>
        )}
      </div>
    </form>
  );
}
