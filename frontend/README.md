# SMART CLASSROOM — Frontend Web (USTHB 2026/2027)

Interface pédagogique moderne pour le projet **Smart Interactive Whiteboard**, construite en React + TypeScript + Tailwind CSS + Konva + PDF.js, et compilée vers `web/app/` sans aucune modification du moteur Computer Vision (`web/js/`, `main.py`, `modules/`).

---

## 🚀 Lancer et Builder

```powershell
cd frontend
npm install
npm run dev       # Serveur de développement Vite (http://localhost:5173)
npm run build     # Compile la version statique dans ../web/app/
```

Pour tester la version compilée (`web/app/`) avec la caméra en local :
```powershell
cd ../web
python -m http.server 8000
# Ouvrir http://localhost:8000/app/
```

---

## 🏗️ Structure (`frontend/src/`)

- `services/visionBridge.ts` : Adaptateur en lecture seule autour des modules vision gelés (`@vision/*` $\rightarrow$ `../web/js/`).
- `services/storage.ts` : Persistance locale (IndexedDB pour documents PDF/images et pages du Studio, `localStorage` pour préférences et métadonnées).
- `services/mock/` : Services simulés (`CourseService`, `LibraryService`, `LessonService`, `StudentService`, `AttendanceService`, `RecordingService`, `NotesService`, `AiService`, `CommunicationService`), prêts à être remplacés par une API backend REST/WebSocket.
- `components/ui/DesignSystem.tsx` : Composants accessibles conformes à `skills/smart-classroom-frontend/SKILL.md` (cibles $\ge 56\text{ px}$ en mode Projection, `data-hand-target`, Light/Dark).
- `components/shared/HandCursor.tsx` : Calque curseur global `#hand-cursor` au-dessus de toute l'interface.
- `pages/studio/TeachingStudioPage.tsx` : Tableau blanc infini Konva, lecteur PDF en vue partagée, Spotlight, mode Présentation, enregistrement MediaRecorder.
- `pages/dashboard/`, `courses/`, `library/`, `planner/`, `attendance/`, `picker/`, `recordings/`, `notes/`, `ai/`, `timer/`, `communication/`, `settings/`, `design/`.

---

## 🔒 Services Simulés (À connecter à un backend en production)

Toutes les fonctionnalités marquées **« Simulation »** vivent derrière des interfaces TypeScript dans `src/services/mock/` :
- **Attendance QR** : génération locale du QR Code (`qrcode`) et simulation de scan côté client sans serveur de vérification.
- **Assistant IA** : client multi-fournisseurs en streaming SSE temps réel (Pollinations par défaut sans clé, Groq `llama-3.3-70b-versatile`, Google Gemini et OpenRouter `openrouter/free` avec clé utilisateur stockée uniquement dans `localStorage` sous `sc_ai_config`), mémoire de conversation, rendu Markdown/LaTeX hors ligne (`katex`) et bouton d'arrêt (`AbortController`).
- **Communication** : prévisualisation d'e-mails sans envoi SMTP réel.
- **Cours / Étudiants / Notes** : persistés localement dans le navigateur (`localStorage` + `IndexedDB`).
