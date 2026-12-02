import React from "react";
import { AlertTriangle, Inbox, Loader2, X } from "lucide-react";

/* ==================== Button & IconButton ==================== */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  actionId?: string;
  active?: boolean;
  size?: "sm" | "md" | "lg";
}

export const Button: React.FC<ButtonProps> = ({
  variant = "secondary",
  actionId,
  active = false,
  size = "md",
  className = "",
  children,
  ...rest
}) => {
  const base =
    "sc-transition inline-flex items-center justify-center gap-2 font-medium rounded-lg cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed";

  const sizes: Record<string, string> = {
    sm: "px-3 py-1.5 text-sm min-h-[38px]",
    md: "px-4 py-2.5 text-sm min-h-[44px]",
    lg: "px-5 py-3 text-base min-h-[52px]",
  };

  const variants: Record<ButtonVariant, string> = {
    primary:
      "bg-[var(--sc-accent)] text-[var(--sc-accent-fg)] hover:bg-[var(--sc-accent-hover)] border border-transparent shadow-sm",
    secondary:
      "bg-[var(--sc-surface)] text-[var(--sc-text)] border border-[var(--sc-border)] hover:bg-[var(--sc-bg)]",
    ghost:
      "bg-transparent text-[var(--sc-text-secondary)] hover:bg-[var(--sc-bg)] hover:text-[var(--sc-text)] border border-transparent",
    danger:
      "bg-[var(--sc-danger)] text-white hover:opacity-90 border border-transparent",
    icon:
      "p-2.5 bg-[var(--sc-surface)] text-[var(--sc-text)] border border-[var(--sc-border)] hover:bg-[var(--sc-bg)]",
  };

  const activeCls = active
    ? "ring-2 ring-[var(--sc-accent)] bg-[var(--sc-accent-light)] text-[var(--sc-accent)] font-semibold"
    : "";

  return (
    <button
      type="button"
      data-hand-target=""
      data-action={actionId}
      className={`${base} ${sizes[size]} ${variants[variant]} ${activeCls} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

export interface IconButtonProps extends ButtonProps {
  label: string;
}

export const IconButton: React.FC<IconButtonProps> = ({ label, children, ...rest }) => (
  <Button variant="icon" aria-label={label} title={label} {...rest}>
    {children}
  </Button>
);

/* ==================== Card ==================== */
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ children, className = "", title, subtitle, actions }) => (
  <div
    className={`bg-[var(--sc-surface)] border border-[var(--sc-border)] rounded-xl p-5 shadow-[var(--sc-shadow)] ${className}`}
  >
    {(title || actions) && (
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          {title && <h3 className="text-lg font-semibold text-[var(--sc-text)]">{title}</h3>}
          {subtitle && <p className="text-sm text-[var(--sc-text-secondary)] mt-0.5">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </div>
);

/* ==================== StatusBadge ==================== */
export type BadgeTone = "simulation" | "ok" | "warning" | "error" | "neutral";

export const StatusBadge: React.FC<{ tone?: BadgeTone; children: React.ReactNode; className?: string }> = ({
  tone = "neutral",
  children,
  className = "",
}) => {
  const tones: Record<BadgeTone, string> = {
    simulation: "bg-[var(--sc-warning-bg)] text-[var(--sc-warning)] border border-amber-300/40",
    ok: "bg-[var(--sc-accent-light)] text-[var(--sc-accent)] border border-emerald-400/30",
    warning: "bg-[var(--sc-warning-bg)] text-[var(--sc-warning)] border border-amber-300/40",
    error: "bg-[var(--sc-danger-bg)] text-[var(--sc-danger)] border border-red-300/40",
    neutral: "bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] border border-[var(--sc-border)]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
};

/* ==================== Modal & ConfirmDialog ==================== */
export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, onClose, title, children, maxWidth = "max-w-lg" }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidth} bg-[var(--sc-surface)] border border-[var(--sc-border)] rounded-2xl shadow-[var(--sc-shadow-md)] p-6`}
      >
        <div className="flex items-center justify-between gap-4 pb-3 mb-4 border-b border-[var(--sc-border)]">
          <h2 className="text-xl font-semibold text-[var(--sc-text)]">{title}</h2>
          <IconButton label="Fermer" onClick={onClose} actionId="modal:close">
            <X className="w-5 h-5" />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  danger = true,
  onConfirm,
  onCancel,
}) => (
  <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
    <p className="text-[var(--sc-text-secondary)] mb-6">{message}</p>
    <div className="flex justify-end gap-3 sc-action-group">
      <Button variant="secondary" onClick={onCancel} actionId="confirm:cancel">
        {cancelLabel}
      </Button>
      <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} actionId="confirm:ok">
        {confirmLabel}
      </Button>
    </div>
  </Modal>
);

/* ==================== Tabs ==================== */
export const Tabs: React.FC<{
  tabs: Array<{ id: string; label: string; icon?: React.ReactNode }>;
  activeTab: string;
  onChange: (id: string) => void;
}> = ({ tabs, activeTab, onChange }) => (
  <div className="flex flex-wrap gap-2 sc-action-group border-b border-[var(--sc-border)] pb-2" role="tablist">
    {tabs.map((tab) => (
      <Button
        key={tab.id}
        role="tab"
        aria-selected={activeTab === tab.id}
        variant={activeTab === tab.id ? "primary" : "ghost"}
        onClick={() => onChange(tab.id)}
        actionId={`tab:${tab.id}`}
      >
        {tab.icon}
        <span>{tab.label}</span>
      </Button>
    ))}
  </div>
);

/* ==================== Form Controls ==================== */
export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label?: string }> = ({
  label,
  className = "",
  ...rest
}) => (
  <label className="block w-full">
    {label && <span className="block text-sm font-medium text-[var(--sc-text-secondary)] mb-1.5">{label}</span>}
    <input
      className={`w-full px-3.5 py-2.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text)] focus:border-[var(--sc-accent)] ${className}`}
      {...rest}
    />
  </label>
);

export const Select: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & {
    label?: string;
    options: Array<{ value: string; label: string }>;
  }
> = ({ label, options, className = "", ...rest }) => (
  <label className="block w-full">
    {label && <span className="block text-sm font-medium text-[var(--sc-text-secondary)] mb-1.5">{label}</span>}
    <select
      className={`w-full px-3.5 py-2.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text)] ${className}`}
      {...rest}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  </label>
);

export const Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  actionId?: string;
}> = ({ checked, onChange, label, actionId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    data-hand-target=""
    data-action={actionId}
    onClick={() => onChange(!checked)}
    className="sc-transition flex items-center justify-between gap-4 px-3 py-2 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] cursor-pointer min-h-[48px]"
  >
    <span className="text-sm font-medium text-[var(--sc-text)]">{label}</span>
    <span
      className={`w-12 h-7 rounded-full p-1 sc-transition flex items-center ${
        checked ? "bg-[var(--sc-accent)] justify-end" : "bg-slate-400 justify-start"
      }`}
    >
      <span className="w-5 h-5 rounded-full bg-white shadow" />
    </span>
  </button>
);

export const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, onChange }) => (
  <label className="block w-full">
    <div className="flex justify-between text-sm mb-1">
      <span className="text-[var(--sc-text-secondary)] font-medium">{label}</span>
      <span className="font-semibold text-[var(--sc-text)]">{value}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[var(--sc-accent)] cursor-pointer"
    />
  </label>
);

/* ==================== States: Empty, Error, Loading, Toast ==================== */
export const EmptyState: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-[var(--sc-border)] rounded-2xl bg-[var(--sc-surface)]">
    <Inbox className="w-10 h-10 text-[var(--sc-text-meta)] mb-3" />
    <h3 className="text-lg font-semibold text-[var(--sc-text)]">{title}</h3>
    {description && <p className="text-sm text-[var(--sc-text-secondary)] max-w-md mt-1 mb-4">{description}</p>}
    {action}
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--sc-danger-bg)] border border-red-400/40 text-[var(--sc-danger)]">
    <div className="flex items-center gap-3">
      <AlertTriangle className="w-5 h-5 shrink-0" />
      <span className="text-sm font-medium">{message}</span>
    </div>
    {onRetry && (
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Réessayer
      </Button>
    )}
  </div>
);

export const LoadingSkeleton: React.FC<{ label?: string }> = ({ label = "Chargement..." }) => (
  <div className="flex items-center gap-3 p-6 rounded-xl bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text-secondary)]">
    <Loader2 className="w-5 h-5 animate-spin text-[var(--sc-accent)]" />
    <span className="text-sm font-medium">{label}</span>
  </div>
);

export const Toast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[9000] px-5 py-2.5 rounded-full bg-[var(--sc-navy)] text-white text-sm font-medium shadow-lg"
    >
      {message}
    </div>
  );
};
