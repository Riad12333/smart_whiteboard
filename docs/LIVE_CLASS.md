# Live class (student view)

Students follow the lesson live from their phone or laptop: they see the board
and the teacher's camera, ask questions, and ask permission to write on the board.

## How it works

```
Teacher PC                                   Students (same Wi-Fi)
┌──────────────────────────────┐            ┌──────────────────────────┐
│ server/index.js  (port 8080) │◄─WebSocket─┤ #/student page           │
│  - serves web/ (the app)     │   /live    │  - board (read only)     │
│  - relays live messages      │            │  - teacher camera        │
│ Board page (localhost:8080)  │◄──WebRTC──►│  - questions             │
│  - "Direct" panel            │  (camera)  │  - "Demander à écrire"   │
└──────────────────────────────┘            └──────────────────────────┘
```

- The board is sent as JSON snapshots of the current page (at most every 120 ms).
  Images are sent once, not with every snapshot.
- Students can only send pen strokes, and only after the teacher accepts their
  request. The server checks and cleans every stroke.
- Only a browser on the teacher's PC (localhost) can join as the teacher.
- The camera uses WebRTC directly between the teacher and each student. No
  internet is needed.

## Run it in class

```bash
cd frontend && npm install && npm run build   # builds the app into web/app
cd ../server && npm install && npm start      # prints the student link
```

1. On the teacher PC, open `http://localhost:8080/app/`.
2. Click **Direct** in the left dock, then **Démarrer la classe en direct**.
3. Students scan the QR code, or open the printed link
   (`http://<teacher-ip>:8080/app/#/student`), and type their name.
4. Optional: **Partager ma caméra et mon micro**.

## Develop it

Run `npm start` in `server/` and `npm run dev -- --host` in `frontend/`.
Vite forwards `/live` to the server, so the student link is
`http://<your-ip>:5173/#/student`.

## Files

- `server/index.js`: HTTP server and WebSocket relay
- `server/liveStats.js`: pure pulse aggregation, quiz validation, and leaderboard helpers
- `frontend/src/services/liveClass.ts`: connection, board publishing, camera calls, pulse & quiz state
- `frontend/src/components/live/TeacherLivePanel.tsx`: teacher panel (pulse gauge, quick quiz launch, roster, questions)
- `frontend/src/components/live/PulseFloatingBadge.tsx`: draggable/hideable board pulse badge
- `frontend/src/components/live/QuickQuizModal.tsx`: AI/manual quick quiz editor and live results
- `frontend/src/components/live/LiveInbox.tsx`: live requests, questions, and AI thematic grouping
- `frontend/src/utils/liveAi.ts` & `liveAiParsers.ts`: AI quiz/theme JSON parsers and local clustering fallback
- `frontend/src/pages/student/StudentLivePage.tsx`: student page (board, camera, pulse buttons, quick quiz)
- `frontend/src/components/whiteboard/BoardRenderer.tsx`: read-only board drawing

## New Live Class Features

1. **Compris / pas compris (Real-time comprehension pulse)**
   - Students tap one of 3 large buttons (`Je suis perdu` / `À moitié` / `Compris`).
   - Anonymous totals are aggregated on the server (`pulse_stats`) and throttled to at most 1 update/second.
   - Teacher sees a stacked gauge in `TeacherLivePanel`, a draggable/hideable badge on the board (`PulseFloatingBadge`), an orange alert when `lost > 30%`, and can reset manually or on each page change.

2. **Quiz éclair (Quick Quiz)**
   - Teacher generates a 1-question MCQ from the current page text via the AI service (or enters one manually), edits question/4 choices/correct index/duration (`15`, `30`, or `60 s`) and optional Top 3 leaderboard.
   - Server broadcasts `quiz_start` without the answer, accepts 1 vote per student within the deadline, and broadcasts `quiz_reveal` when time expires or the teacher reveals.
   - Teacher can insert the final results onto the whiteboard.

3. **Questions triées par l'IA (AI Question Grouping)**
   - When `>= 3` unanswered questions are pending in `LiveInbox`, the teacher can click **Trier avec l'IA**.
   - Only anonymized `{ id, text }` pairs (never student names) are sent to the AI provider.
   - If the AI is offline or returns invalid JSON, a local keyword-similarity clustering fallback activates with a **Tri local (IA indisponible)** banner.
   - Teacher can mark a whole theme as answered or generate an editable explanation to insert on the board.

## WebSocket Messages (Added)

- Student -> Server (max 2 KB, rate-limited):
  - `pulse { value: "ok" | "half" | "lost" }` (max 1 change/sec)
  - `quiz_answer { id, index }` (1 answer per quiz, within `endsAt`, `index` in `0..3`)
- Teacher -> Server (`localhost` only):
  - `pulse_reset`
  - `quiz_start { question, choices[4], durationSec, explanation?, showLeaderboard? }`
  - `quiz_reveal { id, correctIndex, explanation? }`
  - `quiz_clear`
- Server -> Clients:
  - `pulse_stats { stats: { ok, half, lost, total } }` (teacher only)
  - `my_pulse { value }` (student ack)
  - `quiz_start { quiz }` (students, without `correctIndex` or `explanation`)
  - `quiz_state { quiz, results }` / `quiz_results { results }` (teacher)
  - `quiz_answer_ack { id, index }` (student ack)
  - `quiz_reveal { quiz, results }` / `quiz_clear` (broadcast)

## Limits

- **Single local network**: teacher and students must share the same LAN/Wi-Fi.
- **No strong student authentication**: students join by entering a display name; there is no login or account verification.
- **AI provider privacy**: AI quick quiz and AI question grouping send page text or anonymized question text (`id` + `text`, never student names) to the configured AI provider when online.
