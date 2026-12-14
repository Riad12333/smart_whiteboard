import { VoiceSettings, WakeRecognitionLang, WakeWordState } from "./wakeWordTypes";

export interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives?: number;
  onstart: (() => void) | null;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === "undefined") return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function normalizeRecognizedText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Match "Hey Madjid", "Hey Magic", "Hi Madjid" and close en-US/fr-FR transcriptions
const WAKE_PHRASE_REGEX =
  /\b(?:hey|hi|hay|he|eh|ok)\s+(?:mad?jid[e]?|magid[e]?|magic|magique|majeed|mahjid|madrid|masjid|my\s*jig|ma\s*jig)\b/i;

function editDistance1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) diffs++;
  return diffs <= 1;
}

export function matchesWakePhrase(text: string, customWakePhrase = "Hey Madjid"): boolean {
  const normalized = normalizeRecognizedText(text);
  if (!normalized) return false;
  const target = normalizeRecognizedText(customWakePhrase);
  if (!target || target === "hey madjid") {
    return WAKE_PHRASE_REGEX.test(normalized);
  }
  if (normalized.includes(target)) return true;

  // Fuzzy word-sequence match (1-char tolerance for words >= 4 chars)
  const heardWords = normalized.split(" ");
  const targetWords = target.split(" ");
  if (heardWords.length < targetWords.length) return false;
  for (let start = 0; start <= heardWords.length - targetWords.length; start++) {
    let allMatch = true;
    for (let k = 0; k < targetWords.length; k++) {
      const tw = targetWords[k];
      const hw = heardWords[start + k];
      const ok = tw.length >= 4 ? editDistance1(hw, tw) : hw === tw;
      if (!ok) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

export interface WakeWordEngineCallbacks {
  onStateChange: (state: WakeWordState, detail?: string | null) => void;
  onHeardText?: (text: string) => void;
  onWakeDetected: () => void;
}

const WAKE_COOLDOWN_MS = 2500;
const RESTART_DELAY_MS = 350;

/**
 * Browser-native Web Speech API wake-word listener for "Hey Madjid".
 * Note: SpeechRecognition is not a true offline wake-word engine and may use
 * the browser vendor's online speech recognition service.
 */
export class WebSpeechWakeWordEngine {
  private rec: SpeechRecognitionInstance | null = null;
  private running = false;
  private paused = false;
  private speaking = false;
  private permissionChecked = false;
  private lang: WakeRecognitionLang = "en-US";
  private wakePhrase = "Hey Madjid";
  private lastDetectionAt = 0;
  private startSeq = 0;
  private restartTimer: number | null = null;
  private callbacks: WakeWordEngineCallbacks;

  constructor(callbacks: WakeWordEngineCallbacks) {
    this.callbacks = callbacks;
  }

  isRunning(): boolean {
    return this.running;
  }

  isPaused(): boolean {
    return this.paused;
  }

  setWakePhrase(phrase: string): void {
    this.wakePhrase = phrase.trim() || "Hey Madjid";
    if (this.running && !this.speaking) {
      if (this.paused) {
        this.paused = false;
        this.spawnRecognition();
        return;
      }
      this.callbacks.onStateChange(
        "listening",
        `À l'écoute de « ${this.wakePhrase} » (${this.lang}) — service vocal du navigateur`
      );
    }
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private teardownRecognition(): void {
    this.clearRestartTimer();
    if (this.rec) {
      this.rec.onstart = null;
      this.rec.onresult = null;
      this.rec.onerror = null;
      this.rec.onend = null;
      try {
        this.rec.stop();
      } catch {
        // Ignore already stopped
      }
      this.rec = null;
    }
  }

  private async ensureMicPermissionOnce(): Promise<boolean> {
    if (this.permissionChecked) return true;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onStateChange(
        "unavailable",
        "API microphone indisponible (HTTPS ou localhost requis)."
      );
      return false;
    }

    try {
      if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (perm.state === "denied") {
          this.callbacks.onStateChange(
            "error",
            "Permission microphone refusée dans le navigateur."
          );
          return false;
        }
        if (perm.state === "granted") {
          this.permissionChecked = true;
          return true;
        }
      }
    } catch {
      // Some browsers do not support permissions.query({ name: 'microphone' })
    }

    this.callbacks.onStateChange("waiting_permission", "Autorisez l'accès au microphone...");
    let probe: MediaStream | null = null;
    try {
      probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.permissionChecked = true;
      return true;
    } catch (err: any) {
      const name = err?.name ?? "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        this.callbacks.onStateChange("error", "Permission microphone refusée par l'utilisateur.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        this.callbacks.onStateChange("unavailable", "Aucun microphone détecté sur cet appareil.");
      } else {
        this.callbacks.onStateChange("error", "Impossible d'accéder au microphone.");
      }
      return false;
    } finally {
      probe?.getTracks().forEach((t) => t.stop());
    }
  }

  private spawnRecognition(): void {
    if (!this.running || this.paused || this.speaking) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      this.running = false;
      this.callbacks.onStateChange(
        "unavailable",
        "Reconnaissance vocale continue non supportée sur ce navigateur (utilisez Chrome ou Edge)."
      );
      return;
    }

    this.teardownRecognition();

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = this.lang;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      if (this.running && !this.paused && !this.speaking) {
        this.callbacks.onStateChange(
          "listening",
          `À l'écoute de « ${this.wakePhrase} » (${this.lang}) — service vocal du navigateur`
        );
      }
    };

    rec.onresult = (event: any) => {
      if (!this.running || this.paused || this.speaking) return;
      const lastResult = event.results?.[event.results.length - 1];
      if (!lastResult) return;

      for (let i = 0; i < lastResult.length; i++) {
        const transcript = String(lastResult[i]?.transcript ?? "").trim();
        if (i === 0 && transcript) {
          this.callbacks.onHeardText?.(transcript);
        }
        if (matchesWakePhrase(transcript, this.wakePhrase)) {
          const now = Date.now();
          if (now - this.lastDetectionAt < WAKE_COOLDOWN_MS) return;
          this.lastDetectionAt = now;

          // Pause recognition temporarily while assistant opens and speaks
          this.paused = true;
          this.teardownRecognition();
          this.callbacks.onStateChange("wake_detected", `« ${this.wakePhrase} » détecté !`);
          this.callbacks.onWakeDetected();
          return;
        }
      }
    };

    rec.onerror = (e: any) => {
      const code = e?.error ?? "";
      if (code === "not-allowed" || code === "service-not-allowed") {
        this.running = false;
        this.paused = false;
        this.teardownRecognition();
        this.callbacks.onStateChange("error", "Permission microphone refusée.");
        return;
      }
      if (code === "audio-capture") {
        this.running = false;
        this.paused = false;
        this.teardownRecognition();
        this.callbacks.onStateChange("unavailable", "Aucun microphone disponible.");
        return;
      }
      if (code === "network") {
        this.callbacks.onStateChange(
          "error",
          "Service de reconnaissance vocale du navigateur inaccessible (hors ligne ?)."
        );
        return;
      }
      // "no-speech" and "aborted" are normal in continuous mode; onend handles restart
    };

    rec.onend = () => {
      this.rec = null;
      if (this.running && !this.paused && !this.speaking) {
        this.clearRestartTimer();
        this.restartTimer = window.setTimeout(() => {
          this.spawnRecognition();
        }, RESTART_DELAY_MS);
      }
    };

    try {
      this.rec = rec;
      rec.start();
    } catch {
      this.rec = null;
      this.callbacks.onStateChange("error", "Impossible de démarrer l'écoute vocale.");
    }
  }

  async start(settings: VoiceSettings): Promise<void> {
    this.stop();
    const seq = ++this.startSeq;
    this.lang = settings.recognitionLang;
    this.wakePhrase = settings.wakePhrase?.trim() || "Hey Madjid";

    if (!settings.wakeWordEnabled) {
      this.paused = true;
      this.callbacks.onStateChange("paused", "Détection vocale désactivée dans les paramètres.");
      return;
    }

    if (!getSpeechRecognitionCtor()) {
      this.callbacks.onStateChange(
        "unavailable",
        "Reconnaissance vocale continue non supportée sur ce navigateur (utilisez Chrome ou Edge)."
      );
      return;
    }

    this.callbacks.onStateChange("initializing", "Initialisation de l'écoute vocale...");
    const granted = await this.ensureMicPermissionOnce();
    if (!granted || seq !== this.startSeq) return;

    this.running = true;
    this.paused = false;
    this.spawnRecognition();
  }

  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.teardownRecognition();
    this.callbacks.onStateChange("paused", "Écoute en pause.");
  }

  resume(): void {
    if (!this.running) return;
    this.paused = false;
    if (!this.speaking) {
      this.spawnRecognition();
    }
  }

  setSpeaking(isSpeaking: boolean): void {
    this.speaking = isSpeaking;
    if (isSpeaking) {
      this.teardownRecognition();
    } else if (this.running) {
      // Automatically resume listening after greeting / TTS finishes
      this.paused = false;
      this.clearRestartTimer();
      this.restartTimer = window.setTimeout(() => {
        this.spawnRecognition();
      }, RESTART_DELAY_MS);
    }
  }

  stop(): void {
    this.startSeq++;
    this.running = false;
    this.paused = false;
    this.speaking = false;
    this.teardownRecognition();
  }
}
