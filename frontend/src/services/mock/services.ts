import { lsRead, lsWrite, idbPutFile, idbDeleteFile } from "@/services/storage";
import {
  Announcement,
  AttendanceSession,
  Course,
  DocumentType,
  LessonPlan,
  LibraryDocument,
  RecordingItem,
  Student,
  TeacherNote,
} from "./types";

const SEED_COURSES: Course[] = [
  {
    id: "crs-cv-2026",
    name: "Vision par Ordinateur Avancée",
    subject: "Computer Vision — Master 2",
    description: "Segmentation couleur, morphologie, homographie projective DLT et suivi de main temps réel.",
    chapters: [
      { id: "ch-1", title: "Espaces couleur & Segmentation YCrCb/HSV", durationMin: 90 },
      { id: "ch-2", title: "Transformation projective & Calibration DLT", durationMin: 90 },
      { id: "ch-3", title: "Filtrage temporel 1€ & Détection ML", durationMin: 60 },
    ],
    documentIds: ["doc-sample-diagram"],
    updatedAt: "2026-12-01T10:30:00Z",
  },
  {
    id: "crs-ml-2026",
    name: "Apprentissage Automatique & Deep Learning",
    subject: "Intelligence Artificielle",
    description: "Réseaux convolutifs, architectures SSD légères et inférence ONNX embarquée.",
    chapters: [
      { id: "ch-ml-1", title: "CNN & Extraction de caractéristiques", durationMin: 90 },
      { id: "ch-ml-2", title: "Détecteurs monocoup (SSD & MobileNet)", durationMin: 90 },
    ],
    documentIds: [],
    updatedAt: "2026-11-28T14:15:00Z",
  },
];

const SEED_DOCS: LibraryDocument[] = [
  {
    id: "doc-sample-diagram",
    name: "Architecture_Pipeline_Vision.png",
    type: "image",
    folder: "Vision par Ordinateur",
    sizeBytes: 245760,
    favorite: true,
    courseId: "crs-cv-2026",
    createdAt: "2026-11-25T09:00:00Z",
    lastOpenedAt: "2026-12-01T10:00:00Z",
    sampleUrl: "../assets/lesson_diagram.png",
  },
  {
    id: "doc-sample-pdf",
    name: "Support_Cours_Homographie_DLT.pdf",
    type: "pdf",
    folder: "Vision par Ordinateur/Cours",
    sizeBytes: 1296624,
    favorite: true,
    courseId: "crs-cv-2026",
    createdAt: "2026-11-20T08:30:00Z",
    lastOpenedAt: "2026-11-30T16:00:00Z",
  },
];

const SEED_LESSONS: LessonPlan[] = [
  {
    id: "les-1",
    courseId: "crs-cv-2026",
    title: "Séance 5 : Calibration DLT & Homographie 8x8",
    date: "2026-12-09",
    objectives: "Comprendre l'estimation de H à partir de 4 couples de points et mesurer l'erreur de reprojection.",
    documentIds: ["doc-sample-diagram", "doc-sample-pdf"],
    notes: "Prévoir la démonstration en direct avec la télécommande à 2 boutons.",
    steps: [
      { id: "st-1", title: "Rappel géométrie projective (15 min)", minutes: 15, done: true },
      { id: "st-2", title: "Dérivation du système Ah = b (25 min)", minutes: 25, done: true },
      { id: "st-3", title: "Démonstration interactive au tableau (30 min)", minutes: 30, done: false },
    ],
  },
];

const SEED_STUDENTS: Student[] = [
  { id: "stu-1", matricule: "202131001", fullName: "Amina Benali", group: "G1", email: "a.benali@usthb.dz" },
  { id: "stu-2", matricule: "202131002", fullName: "Yacine Khelifi", group: "G1", email: "y.khelifi@usthb.dz" },
  { id: "stu-3", matricule: "202131003", fullName: "Sara Mansouri", group: "G1", email: "s.mansouri@usthb.dz" },
  { id: "stu-4", matricule: "202131004", fullName: "Karim Boudiaf", group: "G2", email: "k.boudiaf@usthb.dz" },
  { id: "stu-5", matricule: "202131005", fullName: "Lina Cherif", group: "G2", email: "l.cherif@usthb.dz" },
  { id: "stu-6", matricule: "202131006", fullName: "Mehdi Toumi", group: "G2", email: "m.toumi@usthb.dz" },
];

const SEED_NOTES: TeacherNote[] = [
  {
    id: "note-1",
    title: "Points clés pour la soutenance du 9 décembre",
    courseId: "crs-cv-2026",
    content: "1. Montrer que le moteur Python/JS vision n'a pas été modifié.\n2. Démontrer le mode Projection avec la main et les deux boutons.",
    updatedAt: "2026-12-01T18:00:00Z",
  },
];

const SEED_RECORDINGS: RecordingItem[] = [
  {
    id: "rec-demo-1",
    title: "Séance Test — Homographie DLT",
    courseName: "Vision par Ordinateur Avancée",
    durationSec: 185,
    createdAt: "2026-11-29T11:20:00Z",
    markers: [
      { timeSec: 12, label: "Page 1 : Introduction" },
      { timeSec: 95, label: "Page 2 : Système 8x8" },
    ],
    isSimulated: true,
  },
];

const SEED_ANNOUNCEMENTS: Announcement[] = [
  {
    id: "ann-1",
    title: "Démonstration officielle SMART CLASSROOM",
    category: "examen",
    body: "La démonstration officielle aura lieu le mercredi 9 décembre 2026 en salle de TP Vision.",
    createdAt: "2026-12-01T09:00:00Z",
  },
];

export const CourseService = {
  list(): Course[] {
    return lsRead<Course[]>("sc_courses", SEED_COURSES);
  },
  saveAll(courses: Course[]): void {
    lsWrite("sc_courses", courses);
  },
  create(input: Omit<Course, "id" | "updatedAt" | "chapters" | "documentIds">): Course {
    const courses = this.list();
    const created: Course = {
      ...input,
      id: `crs-${Date.now()}`,
      chapters: [],
      documentIds: [],
      updatedAt: new Date().toISOString(),
    };
    this.saveAll([created, ...courses]);
    return created;
  },
  update(id: string, patch: Partial<Course>): Course[] {
    const next = this.list().map((c) =>
      c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c
    );
    this.saveAll(next);
    return next;
  },
  remove(id: string): Course[] {
    const next = this.list().filter((c) => c.id !== id);
    this.saveAll(next);
    return next;
  },
};

export const LibraryService = {
  list(): LibraryDocument[] {
    return lsRead<LibraryDocument[]>("sc_library", SEED_DOCS);
  },
  saveAll(docs: LibraryDocument[]): void {
    lsWrite("sc_library", docs);
  },
  async importFile(file: File, folder = "Général", courseId?: string): Promise<LibraryDocument> {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    let type: DocumentType = "doc";
    if (ext === "pdf") type = "pdf";
    else if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) type = "image";
    else if (["ppt", "pptx"].includes(ext)) type = "pptx";

    const id = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await idbPutFile(id, file, file.type || "application/octet-stream");

    const doc: LibraryDocument = {
      id,
      name: file.name,
      type,
      folder,
      sizeBytes: file.size,
      favorite: false,
      courseId,
      createdAt: new Date().toISOString(),
      hasBinary: true,
    };
    const next = [doc, ...this.list()];
    this.saveAll(next);
    return doc;
  },
  update(id: string, patch: Partial<LibraryDocument>): LibraryDocument[] {
    const next = this.list().map((d) => (d.id === id ? { ...d, ...patch } : d));
    this.saveAll(next);
    return next;
  },
  async remove(id: string): Promise<LibraryDocument[]> {
    await idbDeleteFile(id).catch(() => {});
    const next = this.list().filter((d) => d.id !== id);
    this.saveAll(next);
    return next;
  },
};

export const LessonService = {
  list(): LessonPlan[] {
    return lsRead<LessonPlan[]>("sc_lessons", SEED_LESSONS);
  },
  saveAll(items: LessonPlan[]): void {
    lsWrite("sc_lessons", items);
  },
};

export const StudentService = {
  list(): Student[] {
    return lsRead<Student[]>("sc_students", SEED_STUDENTS);
  },
  saveAll(items: Student[]): void {
    lsWrite("sc_students", items);
  },
};

export const AttendanceService = {
  list(): AttendanceSession[] {
    return lsRead<AttendanceSession[]>("sc_attendance", []);
  },
  saveAll(items: AttendanceSession[]): void {
    lsWrite("sc_attendance", items);
  },
};

export const RecordingService = {
  list(): RecordingItem[] {
    return lsRead<RecordingItem[]>("sc_recordings", SEED_RECORDINGS);
  },
  saveAll(items: RecordingItem[]): void {
    lsWrite("sc_recordings", items);
  },
};

export const NotesService = {
  list(): TeacherNote[] {
    return lsRead<TeacherNote[]>("sc_notes", SEED_NOTES);
  },
  saveAll(items: TeacherNote[]): void {
    lsWrite("sc_notes", items);
  },
};

export const CommunicationService = {
  listAnnouncements(): Announcement[] {
    return lsRead<Announcement[]>("sc_announcements", SEED_ANNOUNCEMENTS);
  },
  saveAnnouncements(items: Announcement[]): void {
    lsWrite("sc_announcements", items);
  },
};

export const AiService = {
  async generate(action: string, prompt: string, docName?: string): Promise<string> {
    await new Promise((r) => setTimeout(r, 350));
    const contextNote = docName ? `\n\n[Référence document : ${docName}]` : "";
    const templates: Record<string, string> = {
      Explain: `Explication structurée (${prompt || "Notion du cours"}) :\n1. Définition : Principe fondamental appliqué en Vision par Ordinateur.\n2. Intuition : Passage de l'espace pixel brut à une représentation géométrique invariante.\n3. Point clé à retenir pour l'examen : Vérifier les hypothèses de linéarité et la sensibilité au bruit.${contextNote}`,
      Summarize: `Résumé synthétique :\n• Objectif principal : stabiliser et projeter les coordonnées détectées.\n• Méthode : résolution DLT 8×8 + filtrage temporel adaptatif.\n• Limites : occultation totale et variation extrême d'éclairage.${contextNote}`,
      "Generate Examples": `Exemples concrets :\n• Exemple 1 : Projection d'un point caméra (320, 240) vers le centre du tableau (640, 360).\n• Exemple 2 : Atténuation du tremblement de 4 px à < 0.5 px via le filtre 1€.${contextNote}`,
      "Generate Exercises": `Exercice proposé (15 min) :\nSoient 4 coins mesurés en pixels caméra. Écrivez le système linéaire Ah = b associé et calculez la matrice d'homographie H normalisée (H33 = 1).${contextNote}`,
      "Generate Quiz": `QCM Rapide (3 questions) :\nQ1. Combien de paires de points faut-il au minimum pour estimer une homographie 2D ? (Rép : 4 non colinéaires)\nQ2. Quel repère MediaPipe correspond au bout de l'index ? (Rép : Landmark 8)\nQ3. Quel filtre adapte sa fréquence de coupure à la vitesse ? (Rép : Filtre 1€)${contextNote}`,
      "Improve Notes": `Notes reformulées pour le tableau :\n• Titre : Pipeline de Détection & Calibration\n• Étape 1 : Acquisition vidéo locale\n• Étape 2 : Extraction des points clés\n• Étape 3 : Projection DLT et lissage${contextNote}`,
      Translate: `English Translation:\n"Interactive whiteboard controlled by hand tracking and a two-button presentation remote, preserving projective geometry accuracy."${contextNote}`,
      "Mind Map": `Carte Mentale :\n[SMART CLASSROOM]\n  ├── Vision (Caméra, Détection, DLT)\n  ├── Interaction (Curseur 75px, Dwell, Télécommande)\n  └── Pédagogie (Canvas, PDF Split View, Présences QR)${contextNote}`,
      "Explain Equation": `Explication de l'équation :\n[u, v, 1]^T ~ H · [x, y, 1]^T\nChaque coordonnée caméra (x, y) est exprimée en coordonnées homogènes, multipliée par la matrice projective 3×3 H, puis divisée par la 3e composante w pour obtenir la position exacte (u, v) sur le tableau.${contextNote}`,
      "Ask My Document": `Réponse basée sur le document sélectionné :\nLe document détaille l'architecture modulaire séparant la couche présentation de la logique mathématique pure et du moteur de vision.${contextNote}`,
    };
    return templates[action] || `Réponse simulée pour "${action}" : ${prompt}${contextNote}`;
  },
};
