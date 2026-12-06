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
- `frontend/src/services/liveClass.ts`: connection, board publishing, camera calls
- `frontend/src/components/live/TeacherLivePanel.tsx`: teacher panel
- `frontend/src/pages/student/StudentLivePage.tsx`: student page
- `frontend/src/components/whiteboard/BoardRenderer.tsx`: read-only board drawing
