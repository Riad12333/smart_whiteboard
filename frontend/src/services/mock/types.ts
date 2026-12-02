export interface CourseChapter {
  id: string;
  title: string;
  durationMin: number;
}

export interface Course {
  id: string;
  name: string;
  subject: string;
  description: string;
  chapters: CourseChapter[];
  documentIds: string[];
  updatedAt: string;
}

export type DocumentType = "pdf" | "image" | "pptx" | "doc";

export interface LibraryDocument {
  id: string;
  name: string;
  type: DocumentType;
  folder: string;
  sizeBytes: number;
  favorite: boolean;
  courseId?: string;
  createdAt: string;
  lastOpenedAt?: string;
  hasBinary?: boolean;
  sampleUrl?: string;
}

export interface LessonStep {
  id: string;
  title: string;
  minutes: number;
  done: boolean;
}

export interface LessonPlan {
  id: string;
  courseId: string;
  title: string;
  date: string;
  objectives: string;
  documentIds: string[];
  notes: string;
  steps: LessonStep[];
}

export interface Student {
  id: string;
  matricule: string;
  fullName: string;
  group: string;
  email: string;
}

export interface AttendanceConfirmation {
  studentId: string;
  studentName: string;
  group: string;
  timestamp: string;
}

export interface AttendanceSession {
  id: string;
  courseId: string;
  lessonTitle: string;
  token: string;
  expiresAt: number;
  active: boolean;
  confirmations: AttendanceConfirmation[];
  createdAt: string;
}

export interface RecordingItem {
  id: string;
  title: string;
  courseName: string;
  durationSec: number;
  createdAt: string;
  markers: Array<{ timeSec: number; label: string }>;
  isSimulated: boolean;
  blobId?: string;
}

export interface TeacherNote {
  id: string;
  title: string;
  courseId?: string;
  content: string;
  updatedAt: string;
}

export interface AiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actionType?: string;
  docRef?: string;
  timestamp: string;
}

export interface Announcement {
  id: string;
  title: string;
  category: "cours" | "examen" | "document" | "info";
  body: string;
  createdAt: string;
}
