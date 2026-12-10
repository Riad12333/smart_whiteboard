import React, { useState } from "react";
import { Minus, Maximize2, Minimize2, X } from "lucide-react";
import { IconButton, StatusBadge } from "@/components/ui/DesignSystem";

interface FloatingWindowProps {
  title: string;
  icon?: React.ReactNode;
  isSimulation?: boolean;
  badgeText?: string;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}

export const FloatingWindow: React.FC<FloatingWindowProps> = ({
  title,
  icon,
  isSimulation = false,
  badgeText,
  expanded = false,
  onToggleExpand,
  onClose,
  className = "",
  children,
}) => {
  const [minimized, setMinimized] = useState(false);

  return (
    <section
      role="dialog"
      aria-label={title}
      className={`ml-surface rounded-[26px] flex flex-col overflow-hidden sc-transition z-40 ml-animate-pop ${className}`}
    >
      <header className="shrink-0 px-4 py-2.5 border-b border-[var(--sc-border)] flex items-center justify-between gap-2 bg-[var(--sc-bg)]/60">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="text-[var(--sc-accent)] shrink-0">{icon}</span>}
          <h3 className="font-semibold text-sm text-[var(--sc-text)] truncate">{title}</h3>
          {isSimulation && <StatusBadge tone="simulation">Simulation</StatusBadge>}
          {badgeText && <StatusBadge tone="ok">{badgeText}</StatusBadge>}
        </div>
        <div className="sc-compact-controls flex items-center gap-1 shrink-0">
          <IconButton
            label={minimized ? "Restaurer" : "Réduire"}
            onClick={() => setMinimized(!minimized)}
            className="!p-1.5 !min-h-[34px] !min-w-[34px]"
          >
            <Minus className="w-4 h-4" />
          </IconButton>
          {onToggleExpand && (
            <IconButton
              label={expanded ? "Réduire l'écran" : "Agrandir l'écran"}
              onClick={() => {
                setMinimized(false);
                onToggleExpand();
              }}
              className="!p-1.5 !min-h-[34px] !min-w-[34px]"
            >
              {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </IconButton>
          )}
          <IconButton
            label={`Fermer ${title}`}
            onClick={onClose}
            className="!p-1.5 !min-h-[34px] !min-w-[34px]"
          >
            <X className="w-4 h-4" />
          </IconButton>
        </div>
      </header>
      {!minimized && <div className="p-4 overflow-y-auto flex-1 min-h-0 flex flex-col">{children}</div>}
    </section>
  );
};
