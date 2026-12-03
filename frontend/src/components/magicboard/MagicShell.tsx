import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, GraduationCap, LayoutGrid, Moon, Settings, Sun } from "lucide-react";
import { Button, IconButton } from "@/components/ui/DesignSystem";
import { useAppConfig } from "@/contexts/AppProviders";

/**
 * Unified top-bar shell for secondary routes (/courses, /settings, etc.)
 * replacing the old admin DashboardLayout sidebar completely.
 */
export const MagicShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { resolvedTheme, setTheme, density, setDensity } = useAppConfig();

  return (
    <div className="min-h-screen flex flex-col bg-[#E8EEF5] dark:bg-[#070C16] text-[var(--sc-text)] p-2 md:p-3 gap-3">
      <header className="bg-[#0F1F38] text-white rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 shadow-lg shrink-0">
        <div className="flex items-center gap-3 sc-action-group">
          <div className="flex items-center gap-2 pr-2">
            <div className="w-9 h-9 rounded-xl bg-[#059669] flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold tracking-tight text-base hidden sm:inline">SMART CLASSROOM</span>
          </div>

          <Button
            size="sm"
            variant="primary"
            onClick={() => navigate("/")}
            actionId="shell:tableau"
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Tableau</span>
          </Button>

          <Button
            size="sm"
            variant={location.pathname === "/courses" ? "primary" : "ghost"}
            className="!text-white hover:!bg-white/10"
            onClick={() => navigate("/courses")}
            actionId="shell:courses"
          >
            <BookOpen className="w-4 h-4" />
            <span>Cours</span>
          </Button>
        </div>

        <div className="flex items-center gap-2 sc-action-group">
          <Button
            size="sm"
            variant="ghost"
            className="!text-white !bg-white/10"
            onClick={() => setDensity(density === "projection" ? "bureau" : "projection")}
          >
            {density === "projection" ? "Projection" : "Bureau"}
          </Button>
          <IconButton
            label="Thème"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className="!bg-white/10 !text-white !border-white/15"
          >
            {resolvedTheme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </IconButton>
          <IconButton
            label="Réglages"
            onClick={() => navigate("/settings")}
            className="!bg-white/10 !text-white !border-white/15"
          >
            <Settings className="w-4 h-4" />
          </IconButton>
        </div>
      </header>

      <main className="flex-1 bg-[var(--sc-surface)] rounded-2xl border border-[var(--sc-border)] p-5 md:p-6 shadow-[var(--sc-shadow)] overflow-y-auto">
        {children}
      </main>
    </div>
  );
};
