import React, { useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppProviders } from "@/contexts/AppProviders";
import { MagicShell } from "@/components/magicboard/MagicShell";
import { HandCursor } from "@/components/shared/HandCursor";
import { LibraryPage } from "@/pages/library/LibraryPage";
import { LessonPlannerPage } from "@/pages/planner/LessonPlannerPage";
import { MagicBoardPage } from "@/pages/magicboard/MagicBoardPage";
import { StudentsPage } from "@/pages/attendance/StudentsPage";
import { AttendancePage } from "@/pages/attendance/AttendancePage";
import { CheckinPage } from "@/pages/attendance/CheckinPage";
import { StudentLivePage } from "@/pages/student/StudentLivePage";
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
  // Students' devices only watch the live class: no vision engine, no hand cursor.
  const isStudentView = useLocation().pathname === "/student";

  useEffect(() => {
    if (!isStudentView) visionBridge.init();
  }, [isStudentView]);

  return (
    <>
      {!isStudentView && <HandCursor />}
      <Routes>
        <Route path="/" element={<MagicBoardPage />} />
        <Route path="/studio" element={<MagicBoardPage />} />
        <Route path="/checkin" element={<CheckinPage />} />
        <Route path="/student" element={<StudentLivePage />} />
        <Route
          path="*"
          element={
            <MagicShell>
              <Routes>
                <Route path="/courses" element={<Navigate to="/" replace />} />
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
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </MagicShell>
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
