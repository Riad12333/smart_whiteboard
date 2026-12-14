import React from "react";
import { Mic, MicOff, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { WakeWordState } from "@/services/voice/wakeWordTypes";

const STATE_META: Record<
  WakeWordState,
  { label: string; dotClass: string; badgeClass: string }
> = {
  initializing: {
    label: "Initialisation...",
    dotClass: "bg-amber-400 animate-pulse",
    badgeClass: "border-amber-400/40 text-amber-700 dark:text-amber-300",
  },
  waiting_permission: {
    label: "Autoriser micro",
    dotClass: "bg-amber-500 animate-pulse",
    badgeClass: "border-amber-500/40 text-amber-700 dark:text-amber-300",
  },
  listening: {
    label: "Hey Madjid actif",
    dotClass: "bg-emerald-500 animate-pulse",
    badgeClass: "border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
  },
  paused: {
    label: "Veille en pause",
    dotClass: "bg-slate-400",
    badgeClass: "border-[var(--ml-border)] text-[var(--ml-muted)]",
  },
  wake_detected: {
    label: "Madjid activé !",
    dotClass: "bg-indigo-500 animate-ping",
    badgeClass: "border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
  },
  unavailable: {
    label: "Wake word inactif",
    dotClass: "bg-slate-400",
    badgeClass: "border-[var(--ml-border)] text-[var(--ml-muted)]",
  },
  error: {
    label: "Erreur micro",
    dotClass: "bg-rose-500",
    badgeClass: "border-rose-500/40 text-rose-600 dark:text-rose-300",
  },
};

export const VoiceStatusIndicator: React.FC<{
  wakeState: WakeWordState;
  wakeDetail?: string | null;
  wakePhrase?: string;
  voiceOutputEnabled: boolean;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onOpenSettings?: () => void;
}> = ({
  wakeState,
  wakeDetail,
  wakePhrase = "Hey Madjid",
  voiceOutputEnabled,
  onTogglePause,
  onToggleMute,
  onOpenSettings,
}) => {
  const baseMeta = STATE_META[wakeState];
  const label =
    wakeState === "listening"
      ? `${wakePhrase} actif`
      : wakeState === "wake_detected"
      ? `${wakePhrase} activé !`
      : baseMeta.label;
  const meta = { ...baseMeta, label };
  const isListening = wakeState === "listening" || wakeState === "wake_detected";
  const canToggle = wakeState === "listening" || wakeState === "paused";

  return (
    <div
      className={`sc-compact-controls flex items-center gap-1 rounded-full border bg-[var(--ml-surface)]/85 px-2 py-1 text-[11px] font-medium ${meta.badgeClass}`}
      title={wakeDetail || meta.label}
    >
      <button
        type="button"
        data-hand-target=""
        onClick={onOpenSettings}
        className="flex items-center gap-1.5 cursor-pointer px-1"
      >
        <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`} />
        {isListening ? <Mic className="h-3 w-3 shrink-0" /> : <MicOff className="h-3 w-3 shrink-0" />}
        <span className="hidden xl:inline max-w-[130px] truncate">{meta.label}</span>
      </button>

      {canToggle && (
        <button
          type="button"
          data-hand-target=""
          onClick={onTogglePause}
          className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          title={wakeState === "listening" ? "Mettre l'écoute en pause" : "Reprendre l'écoute"}
          aria-label={wakeState === "listening" ? "Pause écoute" : "Reprendre écoute"}
        >
          {wakeState === "listening" ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
      )}

      <button
        type="button"
        data-hand-target=""
        onClick={onToggleMute}
        className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        title={voiceOutputEnabled ? "Couper la voix de l'assistant" : "Activer la voix de l'assistant"}
        aria-label={voiceOutputEnabled ? "Couper la voix" : "Activer la voix"}
      >
        {voiceOutputEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3 opacity-60" />}
      </button>
    </div>
  );
};

