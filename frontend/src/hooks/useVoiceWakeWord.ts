import { useCallback, useEffect, useRef, useState } from "react";
import { speakFrench, stopSpeech } from "@/services/voice/speechOutput";
import {
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  WebSpeechWakeWordEngine,
} from "@/services/voice/wakeWordEngine";
import {
  loadVoiceSettings,
  MADJID_GREETING_TEXT,
  saveVoiceSettings,
  VOICE_SETTINGS_EVENT,
  VoiceSettings,
  WakeWordState,
} from "@/services/voice/wakeWordTypes";

export function useVoiceWakeWord(options: {
  autoStart?: boolean;
  onTranscript?: (text: string) => void;
  onWakeDetected?: () => void;
  onWakeCommand?: (command: string) => void;
}) {
  const { autoStart = false, onTranscript, onWakeDetected, onWakeCommand } = options;
  const dictationSupported = Boolean(getSpeechRecognitionCtor());
  const micSupported =
    typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  const [settings, setSettings] = useState<VoiceSettings>(() => loadVoiceSettings());
  const [wakeState, setWakeState] = useState<WakeWordState>(() =>
    autoStart ? "initializing" : "paused"
  );
  const [wakeDetail, setWakeDetail] = useState<string | null>(null);
  const [lastHeard, setLastHeard] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const engineRef = useRef<WebSpeechWakeWordEngine | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const onTranscriptRef = useRef(onTranscript);
  const onWakeDetectedRef = useRef(onWakeDetected);
  const onWakeCommandRef = useRef(onWakeCommand);
  onTranscriptRef.current = onTranscript;
  onWakeDetectedRef.current = onWakeDetected;
  onWakeCommandRef.current = onWakeCommand;

  const stopDictation = useCallback(() => {
    setDictating(false);
    setVoiceStatus(null);
    if (recRef.current) {
      recRef.current.onend = null;
      try {
        recRef.current.stop();
      } catch {
        // Ignore already stopped
      }
      recRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    stopSpeech();
    setSpeaking(false);
    engineRef.current?.setSpeaking(false);
  }, []);

  const speakText = useCallback((text: string) => {
    const s = settingsRef.current;
    if (!s.voiceOutputEnabled) return;
    engineRef.current?.setSpeaking(true);
    speakFrench(text, {
      enabled: s.voiceOutputEnabled,
      rate: 1.0,
      onStart: () => setSpeaking(true),
      onEnd: () => {
        setSpeaking(false);
        engineRef.current?.setSpeaking(false);
      },
    });
  }, []);

  const speakGreeting = useCallback(() => {
    const s = settingsRef.current;
    if (!s.voiceOutputEnabled || !s.spokenGreetingEnabled) {
      // No TTS will play, so resume wake listener after brief cooldown
      window.setTimeout(() => {
        if (settingsRef.current.wakeWordEnabled) {
          engineRef.current?.setSpeaking(false);
        }
      }, 1500);
      return;
    }
    engineRef.current?.setSpeaking(true);
    let settled = false;
    const finishGreeting = () => {
      if (settled) return;
      settled = true;
      setSpeaking(false);
      engineRef.current?.setSpeaking(false);
    };
    const safetyTimer = window.setTimeout(finishGreeting, 8000);
    speakFrench(MADJID_GREETING_TEXT, {
      enabled: true,
      rate: 1.0,
      // Wait briefly so SpeechRecognition finishes releasing the audio device on Windows
      delayMs: 220,
      onStart: () => setSpeaking(true),
      onEnd: () => {
        window.clearTimeout(safetyTimer);
        finishGreeting();
      },
    });
  }, []);

  const restartEngine = useCallback(async (nextSettings?: VoiceSettings) => {
    if (!engineRef.current) return;
    const cfg = nextSettings ?? settingsRef.current;
    await engineRef.current.start(cfg);
  }, []);

  useEffect(() => {
    if (!autoStart) return;

    const engine = new WebSpeechWakeWordEngine({
      onStateChange: (state, detail) => {
        setWakeState(state);
        setWakeDetail(detail ?? null);
      },
      onHeardText: (text) => {
        setLastHeard(text);
      },
      onWakeDetected: () => {
        onWakeDetectedRef.current?.();
      },
    });

    engineRef.current = engine;
    void engine.start(settingsRef.current);

    return () => {
      stopDictation();
      stopSpeech();
      engine.stop();
      engineRef.current = null;
    };
  }, [autoStart, stopDictation]);

  const updateSettings = useCallback(
    (patch: Partial<VoiceSettings>) => {
      const saved = saveVoiceSettings(patch);
      setSettings(saved);
      settingsRef.current = saved;
      if (!saved.voiceOutputEnabled) {
        stopSpeaking();
      }
      if ("wakePhrase" in patch && engineRef.current) {
        engineRef.current.setWakePhrase(saved.wakePhrase);
      }
      if (autoStart && ("wakeWordEnabled" in patch || "recognitionLang" in patch)) {
        void restartEngine(saved);
      }
    },
    [autoStart, restartEngine, stopSpeaking]
  );

  // Sync voice settings across globalVoice (MagicBoardPage) and localVoice (AiFloatingPanel)
  useEffect(() => {
    const onExternalChange = (ev: Event) => {
      const next = (ev as CustomEvent<VoiceSettings>).detail;
      if (!next) return;
      const prev = settingsRef.current;
      setSettings(next);
      settingsRef.current = next;
      if (!next.voiceOutputEnabled) stopSpeaking();
      if (next.wakePhrase !== prev.wakePhrase && engineRef.current) {
        engineRef.current.setWakePhrase(next.wakePhrase);
      }
      if (
        autoStart &&
        (next.wakeWordEnabled !== prev.wakeWordEnabled || next.recognitionLang !== prev.recognitionLang)
      ) {
        void restartEngine(next);
      }
    };
    window.addEventListener(VOICE_SETTINGS_EVENT, onExternalChange);
    return () => window.removeEventListener(VOICE_SETTINGS_EVENT, onExternalChange);
  }, [autoStart, restartEngine, stopSpeaking]);

  const pauseWake = useCallback(async () => {
    engineRef.current?.pause();
  }, []);

  const resumeWake = useCallback(async () => {
    if (!engineRef.current) return;
    if (engineRef.current.isRunning()) {
      engineRef.current.resume();
    } else {
      await engineRef.current.start(settingsRef.current);
    }
  }, []);

  const togglePauseWake = useCallback(async () => {
    if (wakeState === "listening" || wakeState === "wake_detected") {
      await pauseWake();
    } else {
      await resumeWake();
    }
  }, [wakeState, pauseWake, resumeWake]);

  const toggleWakeMode = useCallback(() => {
    void togglePauseWake();
  }, [togglePauseWake]);

  const toggleMuteOutput = useCallback(() => {
    const next = !settingsRef.current.voiceOutputEnabled;
    updateSettings({ voiceOutputEnabled: next });
  }, [updateSettings]);

  const startDictation = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceStatus("Dictée vocale non supportée sur ce navigateur.");
      return;
    }
    if (dictating) {
      stopDictation();
      if (autoStart && settingsRef.current.wakeWordEnabled) {
        void resumeWake();
      }
      return;
    }

    stopDictation();
    stopSpeaking();
    void pauseWake();

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = "fr-FR";
    setDictating(true);
    setVoiceStatus("Dictée vocale en cours...");

    let finalTranscript = "";

    rec.onresult = (event: any) => {
      const last = event.results[event.results.length - 1];
      const text = String(last?.[0]?.transcript ?? "").trim();
      if (text) {
        onTranscriptRef.current?.(text);
        if (last?.isFinal) finalTranscript = text;
      }
      if (last?.isFinal) {
        setDictating(false);
        setVoiceStatus(null);
      }
    };

    rec.onerror = (e: any) => {
      setDictating(false);
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        setVoiceStatus("Accès microphone refusé.");
      } else if (e?.error !== "aborted" && e?.error !== "no-speech") {
        setVoiceStatus("Dictée indisponible.");
      } else {
        setVoiceStatus(null);
      }
    };

    rec.onend = () => {
      setDictating(false);
      if (finalTranscript) {
        onWakeCommandRef.current?.(finalTranscript);
      }
      if (autoStart && settingsRef.current.wakeWordEnabled) {
        window.setTimeout(() => {
          void resumeWake();
        }, 300);
      }
    };

    try {
      rec.start();
      recRef.current = rec;
    } catch {
      setDictating(false);
      setVoiceStatus("Impossible de démarrer la dictée.");
      if (autoStart && settingsRef.current.wakeWordEnabled) {
        void resumeWake();
      }
    }
  }, [autoStart, dictating, pauseWake, resumeWake, stopDictation, stopSpeaking]);

  const stopRecognition = useCallback(() => {
    stopDictation();
    stopSpeaking();
    engineRef.current?.stop();
  }, [stopDictation, stopSpeaking]);

  return {
    supported: dictationSupported || micSupported,
    dictationSupported,
    wakeState,
    wakeDetail,
    lastHeard,
    wakeEnabled: wakeState === "listening" || wakeState === "wake_detected",
    wakeAwake: wakeState === "wake_detected",
    dictating,
    speaking,
    voiceStatus,
    settings,
    updateSettings,
    restartEngine,
    pauseWake,
    resumeWake,
    togglePauseWake,
    toggleWakeMode,
    startDictation,
    stopRecognition,
    speakGreeting,
    speakText,
    stopSpeaking,
    toggleMuteOutput,
  };
}
