import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button, Card, Input, Select, StatusBadge, Switch } from "@/components/ui/DesignSystem";
import { useAppConfig } from "@/contexts/AppProviders";
import { visionBridge, VisionSnapshot } from "@/services/visionBridge";

export const SettingsPage: React.FC = () => {
  const { theme, setTheme, density, setDensity, lang, setLang, accent, setAccent } = useAppConfig();
  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [profName, setProfName] = useState(() => localStorage.getItem("sc_prof_name") || "Dr. ABADA Lyes");
  const [notifEnabled, setNotifEnabled] = useState(true);

  useEffect(() => {
    return visionBridge.subscribe(setVision);
  }, []);

  const rawSettings = visionBridge.getSettingsReadOnly();

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Réglages</h1>
          <p className="text-[var(--sc-text-secondary)]">
            Préférences d'interface et paramètres Computer Vision en lecture seule.
          </p>
        </div>
        <a
          href="../index.html"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] font-medium hover:bg-[var(--sc-bg)]"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Ancienne interface (secours)</span>
        </a>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card title="Apparence & Accessibilité">
          <div className="space-y-4">
            <Input
              label="Profil du professeur"
              value={profName}
              onChange={(e) => {
                setProfName(e.target.value);
                try { localStorage.setItem("sc_prof_name", e.target.value); } catch {}
              }}
            />
            <Select
              label="Thème"
              value={theme}
              onChange={(e) => setTheme(e.target.value as any)}
              options={[
                { value: "light", label: "Clair (Light)" },
                { value: "dark", label: "Sombre (Dark)" },
                { value: "system", label: "Système" },
              ]}
            />
            <Select
              label="Densité d'affichage"
              value={density}
              onChange={(e) => setDensity(e.target.value as any)}
              options={[
                { value: "projection", label: "Projection (Cibles >= 56 px)" },
                { value: "bureau", label: "Bureau (Compact)" },
              ]}
            />
            <Select
              label="Couleur d'accent"
              value={accent}
              onChange={(e) => setAccent(e.target.value as any)}
              options={[
                { value: "emerald", label: "Émeraude (Standard)" },
                { value: "blue", label: "Bleu (Recommandé en mode Marqueur vert)" },
              ]}
            />
            <Select
              label="Langue"
              value={lang}
              onChange={(e) => setLang(e.target.value as any)}
              options={[
                { value: "fr", label: "Français" },
                { value: "en", label: "English" },
              ]}
            />
            <Switch label="Notifications visuelles (Toasts)" checked={notifEnabled} onChange={setNotifEnabled} />
          </div>
        </Card>

        <Card
          title="Moteur Computer Vision (Lecture seule)"
          subtitle="Exposé depuis web/config/settings.json sans modification"
          actions={<StatusBadge tone={vision.hasCamera ? "ok" : "neutral"}>{vision.mode}</StatusBadge>}
        >
          <div className="space-y-3 text-sm">
            <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-1">
              <div><strong>Caméra :</strong> {vision.cameraStatus}</div>
              <div><strong>Résolution cible :</strong> {rawSettings.camera?.frame_width ?? 640} × {rawSettings.camera?.frame_height ?? 480}</div>
              <div><strong>Miroir :</strong> {String(rawSettings.camera?.mirror ?? true)}</div>
              <div><strong>Rayon magnétique :</strong> {rawSettings.interaction?.magnet_radius_px ?? 75} px</div>
              <div><strong>Dwell-click :</strong> {rawSettings.interaction?.dwell_click_ms ?? 900} ms</div>
              <div><strong>Filtre 1€ :</strong> min_cutoff={rawSettings.detection_ml?.one_euro_min_cutoff ?? 1.0}, beta={rawSettings.detection_ml?.one_euro_beta ?? 0.007}</div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-1">
              <div><strong>Télécommande (Anti-répétition) :</strong> {rawSettings.remote?.debounce_sec ?? 0.25} s</div>
              <div><strong>Touches Next :</strong> {(rawSettings.remote?.next_keys ?? ["PageDown", "ArrowRight"]).join(", ")}</div>
              <div><strong>Touches Previous :</strong> {(rawSettings.remote?.prev_keys ?? ["PageUp", "ArrowLeft"]).join(", ")}</div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 sc-action-group">
              <Button variant="secondary" onClick={() => visionBridge.setMode("HAND_ML")}>
                Tester Main ML
              </Button>
              <Button variant="secondary" onClick={() => visionBridge.setMode("MARKER")}>
                Tester Marqueur
              </Button>
              <Button variant="secondary" onClick={() => visionBridge.setMode("MOUSE")}>
                Mode Souris
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
