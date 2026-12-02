import React, { useState } from "react";
import { Minus, Maximize2, X } from "lucide-react";
import { IconButton, StatusBadge } from "@/components/ui/DesignSystem";

interface FloatingWindowProps {
  title: string;
  icon?: React.ReactNode;
  isSimulation?: boolean;
  badgeText?: string;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}

export const FloatingWindow: React.FC<FloatingWindowProps> = ({
  title,
  icon,
  isSimulation = false,
  badgeText,
  onClose,
  className = "",
  children,
}) => {
  const [minimized, setMinimized] = useState(false);

  return (
    <section
      role="dialog"
      aria-label={title}
      className={`bg-[var(--sc-surface)]/95 backdrop-blur-md border border-[var(--sc-border)] rounded-2xl shadow-[var(--sc-shadow-md)] flex flex-col overflow-hidden sc-transition z-40 ${className}`}
    >
      <header className="px-4 py-2.5 border-b border-[var(--sc-border)] flex items-center justify-between gap-2 bg-[var(--sc-bg)]/60">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="text-[var(--sc-accent)] shrink-0">{icon}</span>}
          <h3 className="font-semibold text-sm text-[var(--sc-text)] truncate">{title}</h3>
          {isSimulation && <StatusBadge tone="simulation">Simulation</StatusBadge>}
          {badgeText && <StatusBadge tone="ok">{badgeText}</StatusBadge>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <IconButton
            label={minimized ? "Agrandir" : "Réduire"}
            onClick={() => setMinimized(!minimized)}
            className="!p-1.5 !min-h-[34px] !min-w-[34px]"
          >
            {minimized ? <Maximize2 className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
          </IconButton>
          <IconButton
            label={`Fermer ${title}`}
            onClick={onClose}
            className="!p-1.5 !min-h-[34px] !min-w-[34px]"
          >
            <X className="w-4 h-4" />
          </IconButton>
        </div>
      </header>
      {!minimized && <div className="p-4 overflow-y-auto">{children}</div>}
    </section>
  );
};
