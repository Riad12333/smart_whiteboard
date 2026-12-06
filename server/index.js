// Smart Classroom — local live-class server.
//
// Runs on the teacher's PC. It does two things:
//   1. Serves the built web app (../web) over HTTP so students on the same Wi-Fi
//      can open it from their phone or laptop.
//   2. Relays live-class messages over a WebSocket at /live:
//      board snapshots (teacher -> students), questions and draw requests
//      (students -> teacher), permission changes, and WebRTC signaling for the
//      teacher's camera.
//
// There is one class per server. Only a browser on this PC (localhost) may join
// as the teacher, unless ALLOW_REMOTE_TEACHER=1 is set.
//
// Start:  cd server && npm install && npm start      (PORT=8080 by default)

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT) || 8080;
const ALLOW_REMOTE_TEACHER = process.env.ALLOW_REMOTE_TEACHER === "1";
const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");

// Limits that protect the teacher from a misbehaving student device.
const MAX_STUDENT_MESSAGE_BYTES = 256 * 1024;
const MAX_NAME_LENGTH = 40;
const MAX_QUESTION_LENGTH = 500;
const MAX_STROKE_POINTS = 8000;
const QUESTION_COOLDOWN_MS = 3000;

/* ==================== Static file server ==================== */

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
};

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  if (urlPath === "/") {
    res.writeHead(302, { Location: "/app/" }).end();
    return;
  }
  // Resolve inside WEB_ROOT only (blocks ../ path traversal).
  let filePath = path.resolve(WEB_ROOT, "." + urlPath);
  if (filePath !== WEB_ROOT && !filePath.startsWith(WEB_ROOT + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404).end("Not found");
    return;
  }
  const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
  fs.createReadStream(filePath).pipe(res);
});

/* ==================== Class state ==================== */

let nextId = 1;
const newId = (prefix) => `${prefix}${nextId++}`;

/** @type {import("ws").WebSocket | null} */
let teacher = null;
let teacherId = null;

/** studentId -> { ws, name, handRaised, canDraw, lastQuestionAt } */
const students = new Map();

/** Latest board snapshot from the teacher (sent to students who join late). */
let board = null;
/** Image sources keyed by object id; sent once instead of with every snapshot. */
let boardAssets = {};
/** All questions of the session, oldest first. */
let questions = [];
/** Whether the teacher is currently sharing their camera. */
let cameraOn = false;

function send(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcastToStudents(msg) {
  const data = JSON.stringify(msg);
  for (const s of students.values()) {
    if (s.ws.readyState === s.ws.OPEN) s.ws.send(data);
  }
}

function broadcastAll(msg) {
  send(teacher, msg);
  broadcastToStudents(msg);
}

function rosterMessage() {
  return {
    type: "roster",
    students: [...students.entries()].map(([id, s]) => ({
      id,
      name: s.name,
      handRaised: s.handRaised,
      canDraw: s.canDraw,
    })),
  };
}

function sendRoster() {
  send(teacher, rosterMessage());
}

function sendStudentStatus(id) {
  const s = students.get(id);
  if (s) send(s.ws, { type: "you", handRaised: s.handRaised, canDraw: s.canDraw });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const addr of list || []) {
      if (addr.family === "IPv4" && !addr.internal) out.push(addr.address);
    }
  }
  return out;
}

function isLoopback(address = "") {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, maxLength) : "";
}

/** Accept only plain pen strokes from students, with sane sizes. */
function sanitizeStroke(obj) {
  if (!obj || typeof obj !== "object" || obj.kind !== "stroke") return null;
  if (!Array.isArray(obj.points) || obj.points.length < 2 || obj.points.length > MAX_STROKE_POINTS) return null;
  if (!obj.points.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const color = typeof obj.color === "string" && /^#[0-9a-fA-F]{6}$/.test(obj.color) ? obj.color : "#1e1e1e";
  const width = Number(obj.strokeWidth);
  return {
    id: newId("stu-obj-"),
    kind: "stroke",
    tool: "pen",
    points: obj.points,
    color,
    strokeWidth: Number.isFinite(width) ? Math.min(Math.max(width, 1), 24) : 4,
    opacity: 1,
  };
}

/* ==================== WebSocket relay ==================== */

const wss = new WebSocketServer({ server, path: "/live", maxPayload: 64 * 1024 * 1024 });

wss.on("connection", (ws, req) => {
  const remote = req.socket.remoteAddress;
  /** @type {{ role: "teacher" | "student", id: string } | null} */
  let me = null;

  ws.on("message", (raw) => {
    if (me?.role !== "teacher" && raw.length > MAX_STUDENT_MESSAGE_BYTES) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== "string") return;

    // ---------- First message: who are you? ----------
    if (!me) {
      if (msg.type !== "join") return;
      if (msg.role === "teacher") {
        if (!ALLOW_REMOTE_TEACHER && !isLoopback(remote)) {
          send(ws, { type: "error", code: "teacher_forbidden", message: "Le rôle professeur est réservé au PC du serveur." });
          ws.close();
          return;
        }
        if (teacher) {
          send(teacher, { type: "error", code: "replaced", message: "Un autre onglet professeur a pris la main." });
          teacher.close();
        }
        teacher = ws;
        teacherId = newId("t");
        me = { role: "teacher", id: teacherId };
        boardAssets = {};
        send(ws, {
          type: "welcome",
          role: "teacher",
          id: teacherId,
          lanAddresses: lanAddresses(),
          port: PORT,
          questions,
        });
        sendRoster();
        broadcastToStudents({ type: "teacher", online: true, id: teacherId });
        return;
      }
      const name = cleanText(msg.name, MAX_NAME_LENGTH);
      if (!name) {
        send(ws, { type: "error", code: "name_required", message: "Entrez votre nom." });
        return;
      }
      const id = newId("s");
      students.set(id, { ws, name, handRaised: false, canDraw: false, lastQuestionAt: 0 });
      me = { role: "student", id };
      send(ws, {
        type: "welcome",
        role: "student",
        id,
        name,
        teacherOnline: Boolean(teacher),
        teacherId,
        cameraOn,
        board,
        assets: boardAssets,
        questions,
      });
      sendStudentStatus(id);
      sendRoster();
      return;
    }

    // ---------- Teacher messages ----------
    if (me.role === "teacher") {
      if (ws !== teacher) return;
      switch (msg.type) {
        case "board": {
          if (msg.assets && typeof msg.assets === "object") Object.assign(boardAssets, msg.assets);
          board = { page: msg.page, pageIdx: msg.pageIdx, pageCount: msg.pageCount, view: msg.view };
          broadcastToStudents({ type: "board", ...board, assets: msg.assets || undefined });
          break;
        }
        case "grant":
        case "revoke":
        case "deny": {
          const s = students.get(msg.studentId);
          if (!s) break;
          s.canDraw = msg.type === "grant";
          s.handRaised = false;
          sendStudentStatus(msg.studentId);
          if (msg.type === "deny") send(s.ws, { type: "notice", message: "Le professeur a refusé votre demande pour l'instant." });
          sendRoster();
          break;
        }
        case "revoke_all": {
          for (const [id, s] of students) {
            if (s.canDraw || s.handRaised) {
              s.canDraw = false;
              s.handRaised = false;
              sendStudentStatus(id);
            }
          }
          sendRoster();
          break;
        }
        case "answer":
        case "unanswer": {
          const q = questions.find((x) => x.id === msg.questionId);
          if (!q) break;
          q.answered = msg.type === "answer";
          broadcastAll({ type: "questions", questions });
          break;
        }
        case "clear_questions": {
          questions = [];
          broadcastAll({ type: "questions", questions });
          break;
        }
        case "rtc": {
          const s = students.get(msg.to);
          if (s) send(s.ws, { type: "rtc", from: teacherId, data: msg.data });
          break;
        }
        case "camera": {
          cameraOn = Boolean(msg.on);
          broadcastToStudents({ type: "camera", on: cameraOn });
          break;
        }
      }
      return;
    }

    // ---------- Student messages ----------
    const s = students.get(me.id);
    if (!s) return;
    switch (msg.type) {
      case "question": {
        const text = cleanText(msg.text, MAX_QUESTION_LENGTH);
        const now = Date.now();
        if (!text) break;
        if (now - s.lastQuestionAt < QUESTION_COOLDOWN_MS) {
          send(ws, { type: "notice", message: "Patientez quelques secondes avant une nouvelle question." });
          break;
        }
        s.lastQuestionAt = now;
        questions.push({ id: newId("q"), studentId: me.id, name: s.name, text, time: now, answered: false });
        broadcastAll({ type: "questions", questions });
        break;
      }
      case "hand": {
        if (s.canDraw) break;
        s.handRaised = Boolean(msg.raised);
        sendStudentStatus(me.id);
        sendRoster();
        break;
      }
      case "release": {
        s.canDraw = false;
        s.handRaised = false;
        sendStudentStatus(me.id);
        sendRoster();
        break;
      }
      case "draw": {
        if (!s.canDraw) break;
        const stroke = sanitizeStroke(msg.object);
        if (!stroke) break;
        send(teacher, { type: "draw", from: me.id, name: s.name, pageId: msg.pageId, object: stroke });
        break;
      }
      case "rtc": {
        if (msg.to === teacherId) send(teacher, { type: "rtc", from: me.id, data: msg.data });
        break;
      }
    }
  });

  ws.on("close", () => {
    if (!me) return;
    if (me.role === "teacher") {
      if (ws === teacher) {
        teacher = null;
        cameraOn = false;
        broadcastToStudents({ type: "teacher", online: false });
        broadcastToStudents({ type: "camera", on: false });
      }
      return;
    }
    students.delete(me.id);
    sendRoster();
  });
});

server.listen(PORT, () => {
  const ips = lanAddresses();
  console.log("Smart Classroom live server running.");
  console.log(`  Teacher (this PC): http://localhost:${PORT}/app/`);
  for (const ip of ips) console.log(`  Students (same Wi-Fi): http://${ip}:${PORT}/app/#/student`);
  if (ips.length === 0) console.log("  No network found: connect this PC to the classroom Wi-Fi.");
});
