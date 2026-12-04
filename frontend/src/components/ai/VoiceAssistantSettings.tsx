import React from "react";
import { Globe, Mic, RefreshCw, Volume2 } from "lucide-react";
import { VoiceSettings, WakeRecognitionLang, WakeWordState } from "@/services/voice/wakeWordTypes";

const STATE_LABELS: Record<WakeWordState, string> = {
  initializing: "Initialisation...",
  waiting_permission: "En attente d'autorisation micro",
  listening: "À l'écoute de « Hey Madjid »",
  paused: "Écoute en pause",
  wake_detected: "« Hey Madjid » détecté",
  unavailable: "Reconnaissance non supportée",
  error: "Erreur microphone / réseau",
};

export const VoiceAssistantSettings: React.FC<{
  settings: VoiceSettings;
  wakeState: WakeWordState;
  wakeDetail?: string | null;
  lastHeard?: string | null;
  onUpdate: (patch: Partial<VoiceSettings>) => void;
  onRestart: () => void;
  onTogglePause: () => void;
}> = ({ settings, wakeState, wakeDetail, lastHeard, onUpdate, onRestart, onTogglePause }) => {
  return (
    <div className="rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[var(--sc-text)] flex items-center gap-1.5">
          <Mic className="w-3.5 h-3.5 text-[var(--sc-accent)]" />
          Assistant vocal « Hey Madjid »
        </span>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-[var(--sc-border)] bg-[var(--sc-surface)] text-[var(--sc-text-secondary)]">
          {STATE_LABELS[wakeState]}
        </span>
      </div>

      {wakeDetail && (
        <p className="text-[11px] text-[var(--sc-text-meta)] leading-snug">{wakeDetail}</p>
      )}

      {lastHeard && (
        <p className="text-[11px] font-mono text-[var(--sc-text-secondary)] bg-[var(--sc-surface)] px-2 py-1 rounded border border-[var(--sc-border)] truncate">
          Entendu : « {lastHeard} »
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] cursor-pointer">
          <span>Wake word actif</span>
          <input
            type="checkbox"
            checked={settings.wakeWordEnabled}
            onChange={(e) => onUpdate({ wakeWordEnabled: e.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] cursor-pointer">
          <span>Accueil vocal</span>
          <input
            type="checkbox"
            checked={settings.spokenGreetingEnabled}
            onChange={(e) => onUpdate({ spokenGreetingEnabled: e.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] cursor-pointer">
          <span className="inline-flex items-center gap-1">
            <Volume2 className="w-3 h-3" /> Sortie vocale
          </span>
          <input
            type="checkbox"
            checked={settings.voiceOutputEnabled}
            onChange={(e) => onUpdate({ voiceOutputEnabled: e.target.checked })}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--sc-border)]">
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--sc-text-secondary)]">
          <Globe className="w-3.5 h-3.5" />
          <span>Langue d'écoute :</span>
          <select
            value={settings.recognitionLang}
            onChange={(e) =>
              onUpdate({ recognitionLang: e.target.value as WakeRecognitionLang })
            }
            className="px-2 py-1 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] text-xs text-[var(--sc-text)] outline-none"
          >
            <option value="en-US">en-US (recommandé pour « Hey Madjid »)</option>
            <option value="fr-FR">fr-FR</option>
          </select>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-hand-target=""
            onClick={onRestart}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] hover:border-[var(--sc-accent)] text-[11px] font-medium cursor-pointer"
            title="Relancer l'écoute vocale"
          >
            <RefreshCw className="w-3 h-3" /> Relancer
          </button>
          {(wakeState === "listening" || wakeState === "paused") && (
            <button
              type="button"
              data-hand-target=""
              onClick={onTogglePause}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] hover:border-[var(--sc-accent)] text-[11px] font-medium cursor-pointer"
            >
              {wakeState === "listening" ? "Pause" : "Reprendre"}
            </button>
          )}
        </div>
      </div>

      <p className="text-[10px] text-[var(--sc-text-meta)] leading-snug">
        Utilise la Web Speech API du navigateur (Chrome / Edge, service en ligne possible — ce n'est pas un moteur wake-word hors ligne). Expressions détectées : « Hey Madjid », « Hey Magic », « Hi Madjid ».
      </p>
    </div>
  );
};
