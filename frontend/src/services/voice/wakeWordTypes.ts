export type WakeWordState =
  | "initializing"
  | "waiting_permission"
  | "listening"
  | "paused"
  | "wake_detected"
  | "unavailable"
  | "error";

export type WakeRecognitionLang = "en-US" | "fr-FR";

export interface VoiceSettings {
  wakeWordEnabled: boolean;
  spokenGreetingEnabled: boolean;
  voiceOutputEnabled: boolean;
  recognitionLang: WakeRecognitionLang;
  wakePhrase: string;
}

export const VOICE_SETTINGS_STORAGE_KEY = "sc_voice_settings";

export const MADJID_GREETING_TEXT =
  "Bonjour ! Ravi de vous retrouver. Votre espace de cours est prêt. Que souhaitez-vous faire aujourd'hui ?";

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  wakeWordEnabled: true,
  spokenGreetingEnabled: true,
  voiceOutputEnabled: true,
  recognitionLang: "en-US",
  wakePhrase: "Hey Madjid",
};

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      wakeWordEnabled:
        typeof parsed.wakeWordEnabled === "boolean"
          ? parsed.wakeWordEnabled
          : DEFAULT_VOICE_SETTINGS.wakeWordEnabled,
      spokenGreetingEnabled:
        typeof parsed.spokenGreetingEnabled === "boolean"
          ? parsed.spokenGreetingEnabled
          : DEFAULT_VOICE_SETTINGS.spokenGreetingEnabled,
      voiceOutputEnabled:
        typeof parsed.voiceOutputEnabled === "boolean"
          ? parsed.voiceOutputEnabled
          : DEFAULT_VOICE_SETTINGS.voiceOutputEnabled,
      recognitionLang:
        parsed.recognitionLang === "fr-FR" || parsed.recognitionLang === "en-US"
          ? parsed.recognitionLang
          : DEFAULT_VOICE_SETTINGS.recognitionLang,
      wakePhrase:
        typeof parsed.wakePhrase === "string" && parsed.wakePhrase.trim().length > 0
          ? parsed.wakePhrase.trim().slice(0, 40)
          : DEFAULT_VOICE_SETTINGS.wakePhrase,
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export const VOICE_SETTINGS_EVENT = "sc-voice-settings-changed";

export function saveVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const next: VoiceSettings = {
    ...loadVoiceSettings(),
    ...patch,
  };
  try {
    localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(VOICE_SETTINGS_EVENT, { detail: next }));
  }
  return next;
}
