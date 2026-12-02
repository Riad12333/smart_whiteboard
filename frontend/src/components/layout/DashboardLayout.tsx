import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen,
  CalendarDays,
  FolderOpen,
  LayoutDashboard,
  Mail,
  Menu,
  Moon,
  Palette,
  Play,
  QrCode,
  Settings,
  Shuffle,
  Sparkles,
  StickyNote,
  Sun,
  Timer as TimerIcon,
  Users,
  Video,
  X,
} from "lucide-react";
import { useAppConfig } from "@/contexts/AppProviders";
import { Button, IconButton, StatusBadge } from "@/components/ui/DesignSystem";
import { visionBridge, VisionSnapshot } from "@/services/visionBridge";

export const DashboardLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, resolvedTheme, setTheme, density, setDensity } = useAppConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());

  useEffect(() => {
    return visionBridge.subscribe(setVision);
  }, []);

  const navItems = [
    { path: "/", label: t("overview"), icon: <LayoutDashboard className="w-5 h-5" /> },
    { path: "/courses", label: t("myCourses"), icon: <BookOpen className="w-5 h-5" /> },
    { path: "/library", label: t("courseLibrary"), icon: <FolderOpen className="w-5 h-5" /> },
    { path: "/planner", label: t("lessonPlanner"), icon: <CalendarDays className="w-5 h-5" /> },
    { path: "/students", label: t("students"), icon: <Users className="w-5 h-5" /> },
    { path: "/attendance", label: t("attendance"), icon: <QrCode className="w-5 h-5" /> },
    { path: "/picker", label: "Sélecteur Aléatoire", icon: <Shuffle className="w-5 h-5" /> },
    { path: "/recordings", label: t("recordings"), icon: <Video className="w-5 h-5" /> },
    { path: "/notes", label: t("myNotes"), icon: <StickyNote className="w-5 h-5" /> },
    { path: "/ai", label: t("aiAssistant"), icon: <Sparkles className="w-5 h-5" /> },
    { path: "/timer", label: t("timer"), icon: <TimerIcon className="w-5 h-5" /> },
    { path: "/communication", label: t("communication"), icon: <Mail className="w-5 h-5" /> },
    { path: "/settings", label: t("settings"), icon: <Settings className="w-5 h-5" /> },
    { path: "/design", label: t("designSystem"), icon: <Palette className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-screen flex bg-[var(--sc-bg)] text-[var(--sc-text)]">
      {/* Retractable Sidebar */}
      <aside
        className={`${
          sidebarOpen ? "w-72" : "w-0 overflow-hidden border-r-0"
        } sc-transition shrink-0 bg-[var(--sc-surface)] border-r border-[var(--sc-border)] flex flex-col z-30`}
        aria-label="Navigation principale"
      >
        <div className="p-4 border-b border-[var(--sc-border)] flex items-center justify-between gap-2">
          <div>
            <div className="font-bold text-base tracking-tight text-[var(--sc-text)]">SMART CLASSROOM</div>
            <div className="text-xs text-[var(--sc-text-meta)]">USTHB 2026/2027</div>
          </div>
          <IconButton
            label="Masquer la barre latérale"
            onClick={() => setSidebarOpen(false)}
            actionId="sidebar:close"
          >
            <X className="w-5 h-5" />
          </IconButton>
        </div>

        <div className="p-3">
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => navigate("/studio")}
            actionId="nav:studio"
          >
            <Play className="w-5 h-5" />
            <span>{t("startTeaching")}</span>
          </Button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 flex flex-col gap-1.5 sc-action-group">
          {navItems.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Button
                key={item.path}
                variant={active ? "secondary" : "ghost"}
                active={active}
                className="w-full justify-start"
                onClick={() => navigate(item.path)}
                actionId={`nav:${item.path}`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </Button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-[var(--sc-surface)] border-b border-[var(--sc-border)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-3 sc-action-group">
            {!sidebarOpen && (
              <IconButton
                label="Ouvrir la barre latérale"
                onClick={() => setSidebarOpen(true)}
                actionId="sidebar:open"
              >
                <Menu className="w-5 h-5" />
              </IconButton>
            )}
            <StatusBadge tone={vision.hasCamera ? "ok" : "neutral"}>
              Vision: {vision.mode} {vision.hasCamera ? `(${vision.fps} FPS)` : ""}
            </StatusBadge>
          </div>

          <div className="flex flex-wrap items-center gap-2 sc-action-group">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDensity(density === "projection" ? "bureau" : "projection")}
              actionId="toggle:density"
            >
              {density === "projection" ? t("densityProjection") : t("densityBureau")}
            </Button>
            <IconButton
              label="Changer de thème"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              actionId="toggle:theme"
            >
              {resolvedTheme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </IconButton>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate("/studio")}
              actionId="header:studio"
            >
              <Play className="w-4 h-4" />
              <span>Studio</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
};
