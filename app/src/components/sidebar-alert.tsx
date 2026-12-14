import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, LoaderCircle, SlidersHorizontal } from "lucide-react";

const severityIcons = {
  ready: CircleCheck,
  setup: SlidersHorizontal,
  failure: CircleAlert,
  warning: CircleAlert,
  cancelled: CircleAlert,
  running: LoaderCircle,
  success: CircleCheck,
};

export function SidebarAlert({ severity, title, children, detail, actions, progress }: {
  severity: keyof typeof severityIcons;
  title: string;
  children?: ReactNode;
  detail?: string;
  actions?: ReactNode;
  progress?: number;
}) {
  const Icon = severityIcons[severity];
  return (
    <section className="sidebar-alert" data-severity={severity} aria-label={title}>
      <div role={severity === "failure" ? "alert" : "status"} className="sidebar-alert-message">
        <h3><Icon aria-hidden="true" />{title}</h3>
        {children && <div className="sidebar-alert-body">{children}</div>}
        {detail && <code>{detail}</code>}
      </div>
      {severity === "running" && (
        <progress aria-label={title} max={100} value={progress === undefined ? undefined : Math.max(0, Math.min(100, progress))} />
      )}
      {actions && <div className="sidebar-alert-actions">{actions}</div>}
    </section>
  );
}
