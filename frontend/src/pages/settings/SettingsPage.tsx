import React, { useEffect, useState } from "react";
import { Button, Card, Input, Select, StatusBadge, Switch } from "@/components/ui/DesignSystem";
import { useAppConfig } from "@/contexts/AppProviders";
import { visionBridge, VisionSnapshot } from "@/services/visionBridge";
import { CalibrationModal } from "@/components/shared/CalibrationModal";

export const SettingsPage: React.FC = () => {
  const { theme, setTheme, density, setDensity, accent, setAccent } = useAppConfig();
  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [calibOpen, setCalibOpen] = useState(false);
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
          <h1 className="text-3xl font-bold">Settings</h1>
          <p className="text-[var(--sc-text-secondary)]">
            Interface preferences and read-only Computer Vision settings.
          </p>
        </div>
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
                { value: "projection", label: "Projection (Targets >= 56 px)" },
                { value: "bureau", label: "Desktop (Compact)" },
              ]}
            />
            <Select
              label="Accent color"
              value={accent}
              onChange={(e) => setAccent(e.target.value as any)}
              options={[
                { value: "emerald", label: "Emerald (Standard)" },
                { value: "blue", label: "Blue (Recommended for green marker mode)" },
              ]}
            />
            <Switch label="Visual notifications (toasts)" checked={notifEnabled} onChange={setNotifEnabled} />
          </div>
        </Card>

        <Card
          title="Computer Vision Engine (Read-only)"
          subtitle="Read from web/config/settings.json; no changes are made"
          actions={<StatusBadge tone={vision.hasCamera ? "ok" : "neutral"}>{vision.mode}</StatusBadge>}
        >
          <div className="space-y-3 text-sm">
            <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-1">
              <div><strong>Camera:</strong> {vision.cameraStatus}</div>
              <div><strong>Target resolution:</strong> {rawSettings.camera?.frame_width ?? 640} × {rawSettings.camera?.frame_height ?? 480}</div>
              <div><strong>Mirror:</strong> {String(rawSettings.camera?.mirror ?? true)}</div>
              <div><strong>Magnetic radius:</strong> {rawSettings.interaction?.magnet_radius_px ?? 75} px</div>
              <div><strong>Dwell-click :</strong> {rawSettings.interaction?.dwell_click_ms ?? 900} ms</div>
              <div><strong>1€ filter:</strong> min_cutoff={rawSettings.detection_ml?.one_euro_min_cutoff ?? 1.0}, beta={rawSettings.detection_ml?.one_euro_beta ?? 0.007}</div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-1">
              <div><strong>Remote control (anti-repeat):</strong> {rawSettings.remote?.debounce_sec ?? 0.25} s</div>
              <div><strong>Next keys:</strong> {(rawSettings.remote?.next_keys ?? ["PageDown", "ArrowRight"]).join(", ")}</div>
              <div><strong>Previous keys:</strong> {(rawSettings.remote?.prev_keys ?? ["PageUp", "ArrowLeft"]).join(", ")}</div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 sc-action-group">
              <Button variant="secondary" onClick={() => visionBridge.setMode("HAND_ML")}>
                Tester Main ML
              </Button>
              <Button variant="secondary" onClick={() => visionBridge.setMode("REMOTE")}>
                Tester Remote
              </Button>
              <Button variant="secondary" onClick={() => visionBridge.setMode("MOUSE")}>
                Mode Souris
              </Button>
            </div>

            <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-2">
              <div className="font-semibold">
                Mode caméra / projection :{" "}
                <span className="text-[var(--sc-accent)]">
                  {vision.mappingMode === "PROJECTOR"
                    ? "Cas 1 : Projecteur + Caméra fixe (DLT)"
                    : "Cas 2 : Webcam face à soi (Miroir)"}
                </span>
              </div>
              <div className="text-xs text-[var(--sc-text-secondary)]">
                Calibration DLT : {vision.calibrated ? "Active" : "Non calibrée"} | Erreur validation :{" "}
                {vision.calibrationErrorPx} px
              </div>
              <div className="flex flex-wrap gap-2 pt-1 sc-action-group">
                <Button
                  variant={vision.mappingMode === "SELFIE" ? "primary" : "secondary"}
                  onClick={() => visionBridge.setMappingMode("SELFIE")}
                >
                  Cas 2 : Webcam face à soi
                </Button>
                <Button
                  variant={vision.mappingMode === "PROJECTOR" ? "primary" : "secondary"}
                  onClick={() => visionBridge.setMappingMode("PROJECTOR")}
                >
                  Cas 1 : Projecteur (DLT)
                </Button>
                <Button variant="secondary" onClick={() => setCalibOpen(true)}>
                  Calibrer 4 coins
                </Button>
                <Button variant="secondary" onClick={() => visionBridge.resetBoardCalibration()}>
                  Réinitialiser
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <CalibrationModal open={calibOpen} onClose={() => setCalibOpen(false)} />
    </div>
  );
};
