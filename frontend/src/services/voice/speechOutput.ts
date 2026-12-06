/**
 * French SpeechSynthesis wrapper with overlap prevention and mute support.
 */

let currentUtterance: SpeechSynthesisUtterance | null = null;
let pendingSpeakTimer: number | null = null;

export function isSpeechOutputSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function pickFrenchVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechOutputSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === "fr-fr" && v.localService) ??
    voices.find((v) => v.lang.toLowerCase().startsWith("fr")) ??
    null
  );
}

export function stopSpeech(): void {
  if (pendingSpeakTimer !== null) {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  if (!isSpeechOutputSupported()) return;
  currentUtterance = null;
  window.speechSynthesis.cancel();
}

export function speakFrench(
  text: string,
  options?: {
    enabled?: boolean;
    rate?: number;
    delayMs?: number;
    onStart?: () => void;
    onEnd?: () => void;
  }
): void {
  if (!isSpeechOutputSupported() || options?.enabled === false) {
    options?.onEnd?.();
    return;
  }
  const clean = text.trim();
  if (!clean) {
    options?.onEnd?.();
    return;
  }

  // Cancel any active speech so audio never overlaps
  if (pendingSpeakTimer !== null) {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  const wasBusy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
  if (wasBusy) {
    window.speechSynthesis.cancel();
  }

  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = "fr-FR";
  utterance.rate = options?.rate ?? 1.0;
  utterance.pitch = 1.0;

  const voice = pickFrenchVoice();
  if (voice) utterance.voice = voice;

  utterance.onstart = () => {
    options?.onStart?.();
  };
  utterance.onend = () => {
    if (currentUtterance === utterance) currentUtterance = null;
    options?.onEnd?.();
  };
  utterance.onerror = () => {
    if (currentUtterance === utterance) currentUtterance = null;
    options?.onEnd?.();
  };

  currentUtterance = utterance;
  const triggerSpeak = () => {
    if (currentUtterance !== utterance) return;
    try {
      window.speechSynthesis.resume();
    } catch {
      // Ignore resume errors
    }
    window.speechSynthesis.speak(utterance);
  };

  const effectiveDelay = options?.delayMs ?? (wasBusy ? 80 : 0);
  if (effectiveDelay > 0) {
    pendingSpeakTimer = window.setTimeout(() => {
      pendingSpeakTimer = null;
      triggerSpeak();
    }, effectiveDelay);
  } else {
    triggerSpeak();
  }
}

