import { FieldLabel } from "@/components/app-controls";
import { ChevronRight, X } from "lucide-react";
import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function InspectorPopover({ label, children, disabled, help }: {
  label: string;
  help?: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button type="button" className="inspector-popover-trigger" variant="outline" disabled={disabled}>
          {help ? <FieldLabel help={help}>{label}</FieldLabel> : label}
          <ChevronRight aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="inspector-popover" side="right" align="start" sideOffset={20}
          collisionPadding={16} aria-label={label}>
          <header className="inspector-popover-heading">
            <h3>{help ? <FieldLabel help={help}>{label}</FieldLabel> : label}</h3>
            <Popover.Close asChild>
              <Button type="button" size="icon" variant="ghost" aria-label={`Close ${label.toLowerCase()}`}>
                <X aria-hidden="true" />
              </Button>
            </Popover.Close>
          </header>
          <fieldset className="inspector-popover-fields" disabled={disabled}>
            {children}
          </fieldset>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
