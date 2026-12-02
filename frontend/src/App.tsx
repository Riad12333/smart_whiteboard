import React, { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { AppProviders } from "@/contexts/AppProviders";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { HandCursor } from "@/components/shared/HandCursor";
import { OverviewPage } from "@/pages/dashboard/OverviewPage";
import { CoursesPage } from "@/pages/courses/CoursesPage";
import { LibraryPage } from "@/pages/library/LibraryPage";
import { LessonPlannerPage } from "@/pages/planner/LessonPlannerPage";
import { MagicBoardPage } from "@/pages/magicboard/MagicBoardPage";
import { StudentsPage } from "@/pages/attendance/StudentsPage";
import { AttendancePage } from "@/pages/attendance/AttendancePage";
import { RandomPickerPage } from "@/pages/picker/RandomPickerPage";
import { RecordingsPage } from "@/pages/recordings/RecordingsPage";
import { NotesPage } from "@/pages/notes/NotesPage";
import { AiAssistantPage } from "@/pages/ai/AiAssistantPage";
import { TimerPage } from "@/pages/timer/TimerPage";
import { CommunicationPage } from "@/pages/communication/CommunicationPage";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { DesignSystemPage } from "@/pages/design/DesignSystemPage";
import { visionBridge } from "@/services/visionBridge";

const AppRoutes: React.FC = () => {
  useEffect(() => {
    visionBridge.init();
  }, []);

  return (
    <>
      <HandCursor />
      <Routes>
        <Route path="/" element={<MagicBoardPage />} />
        <Route path="/studio" element={<MagicBoardPage />} />
        <Route
          path="*"
          element={
            <DashboardLayout>
              <Routes>
                <Route path="/overview" element={<OverviewPage />} />
                <Route path="/courses" element={<CoursesPage />} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/planner" element={<LessonPlannerPage />} />
                <Route path="/students" element={<StudentsPage />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/picker" element={<RandomPickerPage />} />
                <Route path="/recordings" element={<RecordingsPage />} />
                <Route path="/notes" element={<NotesPage />} />
                <Route path="/ai" element={<AiAssistantPage />} />
                <Route path="/timer" element={<TimerPage />} />
                <Route path="/communication" element={<CommunicationPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/design" element={<DesignSystemPage />} />
              </Routes>
            </DashboardLayout>
          }
        />
      </Routes>
    </>
  );
};

export const App: React.FC = () => (
  <AppProviders>
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  </AppProviders>
);

export default App;
