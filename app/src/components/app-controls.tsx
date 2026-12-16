import { createContext, useContext, useState } from "react";
import { ToolCheckContext } from "@/components/settings/tool-check-context";
import type { ToolKey } from "@/hooks/use-tool-state";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Info } from "lucide-react";

const fpsOptions = ["Auto from source", "12", "15", "20", "24", "25", "30", "48", "50", "60", "90", "120"];

export type StatusTone = "installed" | "update" | "missing" | "suggested" | "local";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

type ButtonProps = ComponentProps<typeof Button>;

export const InfoIconsVisibility = createContext(true);

export function HelpProvider({ showInfoIcons, children }: { showInfoIcons: boolean; children: ReactNode }) {
  return (
    <InfoIconsVisibility.Provider value={showInfoIcons}>
      <TooltipProvider>{children}</TooltipProvider>
    </InfoIconsVisibility.Provider>
  );
}

export function InfoTooltip({ text }: { text: string }) {
  const visible = useContext(InfoIconsVisibility);
  const [hovered, setHovered] = useState(false);
  if (!visible) return null;

  return (
    <Tooltip open={hovered}>
      <TooltipTrigger asChild>
        <Info className="app-icon help-icon" role="img" aria-label={text} tabIndex={-1}
          onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
          onClick={event => { event.preventDefault(); event.stopPropagation(); }} />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} style={{ zIndex: 200 }} className="max-w-[280px]">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

export function HelpIcon({ text }: { text: string }) {
  return <InfoTooltip text={text} />;
}

export function FieldLabel({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <span className="setting-label">
      <span className="setting-label-text">{children}</span>
      {help && <InfoTooltip text={help} />}
    </span>
  );
}

export function FormRow({
  label,
  help,
  children,
}: {
  label: ReactNode;
  help?: string;
  children: ReactNode;
}) {
  return (
    <label className="form-row">
      {help ? <FieldLabel help={help}>{label}</FieldLabel> : <span className="setting-label">{label}</span>}
      {children}
    </label>
  );
}

export function PrimaryButton({ className, ...props }: ButtonProps) {
  return <Button className={cn("primary", className)} {...props} />;
}

export function SecondaryButton({ className, ...props }: ButtonProps) {
  return <Button variant="outline" className={className} {...props} />;
}

export function PathButton({ className, ...props }: ButtonProps) {
  return <Button variant="outline" className={cn("path-button", className)} {...props} />;
}

export function IconButton({ className, ...props }: ButtonProps) {
  return <Button variant="outline" size="icon" className={cn("icon-button", className)} {...props} />;
}

export function SwitchRow({
  checked,
  onCheckedChange,
  children,
  help,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
  help?: string;
  disabled?: boolean;
}) {
  return (
    <label className="switch-row">
      <Switch aria-label={typeof children === "string" ? children : undefined} disabled={disabled} checked={checked} onCheckedChange={onCheckedChange} />
      {help ? <FieldLabel help={help}>{children}</FieldLabel> : <span>{children}</span>}
    </label>
  );
}

export function RangeControl({
  label,
  help,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
}: {
  label: string;
  help?: string;
  value: string | number;
  min: string | number;
  max: string | number;
  step: string | number;
  displayValue?: ReactNode;
  onChange: (value: string) => void;
}) {
  const progress = (Number(value) - Number(min)) / (Number(max) - Number(min)) * 100;
  return (
    <label className="range-control">
      <FieldLabel help={help}>{label}</FieldLabel>
      <span className="range-control-value">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={typeof displayValue === "string" ? displayValue : undefined}
          style={{ "--range-progress": `${Math.max(0, Math.min(100, progress))}%` } as CSSProperties}
          onChange={(event) => onChange(event.currentTarget.value)} />
        {displayValue !== undefined && <code aria-hidden="true">{displayValue}</code>}
      </span>
    </label>
  );
}

export function ColorControl({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="color-control">
      <FieldLabel help={help}>{label}</FieldLabel>
      <div className="color-row">
        <input type="color" value={value} onChange={(event) => onChange(event.currentTarget.value)} aria-label={`${label} color`} />
        <Input value={value} onChange={(event) => onChange(event.currentTarget.value)} />
      </div>
    </label>
  );
}

export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <Badge className={`status-chip ${tone}`}>{children}</Badge>;
}

export function SettingsSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <div className="must-have-group">
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function ToolAccordionItem({
  value,
  title,
  badge,
  summary,
  hasModels = false,
  checkStatus = true,
  children,
}: {
  value: string;
  title: ReactNode;
  badge?: ReactNode;
  summary: ReactNode;
  hasModels?: boolean;
  checkStatus?: boolean;
  children: ReactNode;
}) {
  const loading = useContext(ToolCheckContext);
  const key = ({ miniforge: "conda", "windows-developer-mode": "windowsDeveloperMode", cuda: "facefusion" } as Record<string, string>)[value] || value;
  const state = loading?.checks[key];
  const pending = checkStatus && loading && state !== "checked";
  const label = state === "failed" ? "Check failed" : state === "checking" ? "Checking..." : "Not checked yet";
  return (
    <AccordionItem value={value} className="tool-dropdown">
      <AccordionTrigger className={`tool-dropdown-head ${hasModels ? "has-models" : "no-models"}`}>
        <strong className="tool-dropdown-head-title">
          {title}
          {pending ? <StatusBadge tone="local">{label}</StatusBadge> : badge}
        </strong>
        <span>{pending ? label : summary}</span>
      </AccordionTrigger>
      <AccordionContent className="tool-dropdown-body">{pending ? <div role="status"><p>{label}</p><button type="button" onClick={() => loading.retry(key as ToolKey)}>Check tool</button></div> : children}</AccordionContent>
    </AccordionItem>
  );
}

export function SelectControl({
  value,
  onChange,
  options,
  placeholder = "Select",
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const emptyValue = "__empty__";
  const normalizedValue = value === "" ? emptyValue : value;

  return (
    <Select value={normalizedValue} onValueChange={(nextValue) => onChange(nextValue === emptyValue ? "" : nextValue)} disabled={disabled}>
      <SelectTrigger className="sidebar-select-trigger">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="sidebar-select-content" position="popper" side="bottom" align="start" sideOffset={4} avoidCollisions={false}>
        {options.map((option) => (
          <SelectItem key={`${option.value}-${option.label}`} value={option.value === "" ? emptyValue : option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FpsSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <SelectControl
      value={value}
      onChange={onChange}
      options={fpsOptions.map((fps) => ({ value: fps === "Auto from source" ? "auto" : fps, label: fps === "Auto from source" ? fps : `${fps} fps` }))} />
  );
}

export function AspectRatioControl({ value, onChange, options, help }: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  help: string;
}) {
  return (
    <FormRow label="Aspect ratio" help={help}>
      <SelectControl value={value} onChange={onChange} options={options} />
    </FormRow>
  );
}
