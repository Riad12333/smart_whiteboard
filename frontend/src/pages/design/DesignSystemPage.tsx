import React, { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Slider,
  StatusBadge,
  Switch,
  Tabs,
  Toast,
} from "@/components/ui/DesignSystem";
import { useAppConfig } from "@/contexts/AppProviders";

export const DesignSystemPage: React.FC = () => {
  const { resolvedTheme, setTheme, density, setDensity } = useAppConfig();
  const [activeTab, setActiveTab] = useState("components");
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [switchVal, setSwitchVal] = useState(true);
  const [sliderVal, setSliderVal] = useState(75);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-[var(--sc-text)]">Design System — SMART CLASSROOM</h1>
          <p className="text-[var(--sc-text-secondary)]">
            Jetons Light/Dark, densité Projection (cibles &ge; 56 px) et composants accessibles.
          </p>
        </div>
        <div className="flex gap-3 sc-action-group">
          <Button
            variant="secondary"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            actionId="design:theme"
          >
            Thème : {resolvedTheme === "dark" ? "Sombre" : "Clair"}
          </Button>
          <Button
            variant="primary"
            onClick={() => setDensity(density === "projection" ? "bureau" : "projection")}
            actionId="design:density"
          >
            Densité : {density === "projection" ? "Projection" : "Bureau"}
          </Button>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: "components", label: "Boutons & Badges" },
          { id: "inputs", label: "Formulaires & Modales" },
          { id: "states", label: "États (Empty / Error / Loading)" },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === "components" && (
        <div className="grid md:grid-cols-2 gap-6">
          <Card title="Variantes de Boutons" subtitle="Tous les boutons portent data-hand-target">
            <div className="flex flex-wrap gap-3 sc-action-group">
              <Button variant="primary" onClick={() => triggerToast("Action Primary")}>
                <Plus className="w-5 h-5" /> Primary
              </Button>
              <Button variant="secondary" onClick={() => triggerToast("Action Secondary")}>
                Secondary
              </Button>
              <Button variant="ghost" onClick={() => triggerToast("Action Ghost")}>
                Ghost
              </Button>
              <Button variant="danger" onClick={() => setConfirmOpen(true)}>
                <Trash2 className="w-5 h-5" /> Danger
              </Button>
            </div>
          </Card>

          <Card title="StatusBadges" subtitle="Étiquetage honnête des simulations">
            <div className="flex flex-wrap gap-3">
              <StatusBadge tone="ok">
                <Check className="w-3.5 h-3.5" /> OK
              </StatusBadge>
              <StatusBadge tone="simulation">Simulation</StatusBadge>
              <StatusBadge tone="warning">Attention</StatusBadge>
              <StatusBadge tone="error">Erreur</StatusBadge>
              <StatusBadge tone="neutral">Neutre</StatusBadge>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "inputs" && (
        <Card title="Contrôles de Formulaire & Modales">
          <div className="grid md:grid-cols-2 gap-4 mb-6">
            <Input label="Nom du cours" placeholder="Vision par Ordinateur" />
            <Select
              label="Mode de détection"
              options={[
                { value: "HAND_ML", label: "Main (ML)" },
                { value: "MARKER", label: "Marqueur (HSV)" },
                { value: "MOUSE", label: "Souris" },
              ]}
            />
            <Switch label="Afficher la grille du tableau" checked={switchVal} onChange={setSwitchVal} />
            <Slider label="Rayon magnétique (px)" value={sliderVal} min={30} max={120} onChange={setSliderVal} />
          </div>
          <div className="flex gap-3 sc-action-group">
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              Ouvrir Modale
            </Button>
            <Button variant="danger" onClick={() => setConfirmOpen(true)}>
              Ouvrir Confirmation
            </Button>
          </div>
        </Card>
      )}

      {activeTab === "states" && (
        <div className="space-y-4">
          <LoadingSkeleton label="Chargement des ressources pédagogiques..." />
          <ErrorState message="Impossible d'accéder à la caméra : mode souris activé." onRetry={() => triggerToast("Nouvelle tentative")} />
          <EmptyState
            title="Aucun document dans ce dossier"
            description="Importez un PDF ou une image pour l'afficher dans le Teaching Studio."
            action={
              <Button variant="primary" onClick={() => triggerToast("Import déclenché")}>
                Importer un document
              </Button>
            }
          />
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Exemple de Modale">
        <p className="text-[var(--sc-text-secondary)] mb-4">
          Cette modale respecte les jetons de couleur Light/Dark et les cibles tactiles du mode Projection.
        </p>
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => setModalOpen(false)}>
            Fermer
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirmer la suppression"
        message="Cette action est irréversible. Voulez-vous vraiment continuer ?"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          triggerToast("Suppression confirmée");
        }}
      />

      <Toast message={toastMsg} />
    </div>
  );
};
