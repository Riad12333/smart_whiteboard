import React from "react";

interface SpotlightOverlayProps {
  active: boolean;
  x: number;
  y: number;
  radius?: number;
  magnifier?: boolean;
}

/**
 * Spotlight overlay dimming the screen except a circular focus zone around (x, y).
 */
export const SpotlightOverlay: React.FC<SpotlightOverlayProps> = ({
  active,
  x,
  y,
  radius = 130,
  magnifier = false,
}) => {
  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-40"
      style={{
        background: `radial-gradient(circle ${radius}px at ${x}px ${y}px, transparent 0%, rgba(11, 18, 32, 0.78) 100%)`,
      }}
    >
      {magnifier && (
        <div
          className="fixed px-2.5 py-1 rounded-full bg-[var(--sc-navy)] text-white text-xs font-semibold shadow"
          style={{ left: x + radius * 0.65, top: y - radius * 0.65 }}
        >
          Loupe x2
        </div>
      )}
    </div>
  );
};
