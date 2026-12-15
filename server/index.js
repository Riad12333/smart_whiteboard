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
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { proxyPhoneCamera } from "./phoneCamProxy.js";
import {
  computeCalibrationMetrics,
  deleteSavedCalibration,
  estimateHomographyNormalizedDLT,
  loadSavedCalibration,
  saveCalibration,
} from "./calibration.js";
import {
  canChangePulse,
  computePulseStats,
  computeQuizResults,
  isValidPulseValue,
  pulseStatsEqual,
  recordQuizAnswer,
  revealQuiz,
  sanitizeQuizStart,
  toPublicQuiz,
} from "./liveStats.js";

const PORT = Number(process.env.PORT) || 8080;
const ALLOW_REMOTE_TEACHER = process.env.ALLOW_REMOTE_TEACHER === "1";
const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");

// Limits that protect the teacher from a misbehaving student device.
const MAX_STUDENT_MESSAGE_BYTES = 256 * 1024;
const MAX_STUDENT_SMALL_MESSAGE_BYTES = 2048;
const MAX_NAME_LENGTH = 40;
const MAX_QUESTION_LENGTH = 500;
const MAX_STROKE_POINTS = 8000;
const QUESTION_COOLDOWN_MS = 3000;
const PULSE_COOLDOWN_MS = 1000;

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
  if (urlPath === "/phonecam") {
    // Phone camera stream (camera.phone_stream_url), served on our origin.
    proxyPhoneCamera(req, res, path.join(WEB_ROOT, "config/settings.json"));
    return;
  }
  if (urlPath === "/api/calibration" && req.method === "GET") {
    const saved = loadSavedCalibration();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(saved || { calibrated: false }));
    return;
  }
  if (urlPath === "/api/calibration" && req.method === "DELETE") {
    deleteSavedCalibration();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, calibrated: false }));
    return;
  }
  if (urlPath === "/api/calibration/solve" && req.method === "POST") {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total <= 256 * 1024) chunks.push(c);
    });
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        const srcPoints = body.srcPoints;
        const dstPoints = body.dstPoints;
        const uiSize = Array.isArray(body.uiSize) ? body.uiSize : [1280, 720];
        const mode = typeof body.mode === "string" ? body.mode : "projected_dlt";
        const H = estimateHomographyNormalizedDLT(srcPoints, dstPoints);
        const metrics = computeCalibrationMetrics(H, srcPoints, dstPoints, body.cornerGroups || null);
        const record = {
          calibrated: true,
          mode,
          H,
          uiSize,
          srcPoints,
          dstPoints,
          ...metrics,
          updatedAt: new Date().toISOString(),
        };
        saveCalibration(record);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, ...record }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err?.message || "Invalid calibration payload" }));
      }
    });
    return;
  }
  if (urlPath.startsWith("/api/pollinations")) {
    const targetPath = urlPath.replace(/^\/api\/pollinations/, "") || "/";
    const query = (req.url || "").includes("?") ? (req.url || "").slice((req.url || "").indexOf("?")) : "";
    const proxyReq = https.request(
      `https://text.pollinations.ai${targetPath}${query}`,
      {
        method: req.method || "POST",
        headers: {
          "content-type": req.headers["content-type"] || "application/json",
          accept: req.headers["accept"] || "text/event-stream, text/plain, */*",
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    proxyReq.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("Pollinations proxy error");
    });
    req.pipe(proxyReq);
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

/** studentId -> { ws, name, handRaised, canDraw, lastQuestionAt, pulse, lastPulseAt } */
const students = new Map();

/** Latest board snapshot from the teacher (sent to students who join late). */
let board = null;
/** Image sources keyed by object id; sent once instead of with every snapshot. */
let boardAssets = {};
/** All questions of the session, oldest first. */
let questions = [];
/** Whether the teacher is currently sharing their camera. */
let cameraOn = false;
/** Current quick quiz state & cumulative session leaderboard. */
let activeQuiz = null;
const quizScores = new Map();
/** Throttled pulse stats state for teacher. */
let lastPulseSent = { ok: 0, half: 0, lost: 0, total: 0 };
let lastPulseSentAt = 0;
let pulseTimer = null;

function flushPulseStats(force = false) {
  if (pulseTimer) {
    clearTimeout(pulseTimer);
    pulseTimer = null;
  }
  const stats = computePulseStats(students.values());
  if (!force && pulseStatsEqual(stats, lastPulseSent)) return;
  lastPulseSent = stats;
  lastPulseSentAt = Date.now();
  send(teacher, { type: "pulse_stats", stats });
}

function schedulePulseBroadcast() {
  const wait = Math.max(0, 1000 - (Date.now() - lastPulseSentAt));
  if (wait === 0) {
    flushPulseStats();
    return;
  }
  if (!pulseTimer) {
    pulseTimer = setTimeout(() => flushPulseStats(), wait);
  }
}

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
          pulseStats: computePulseStats(students.values()),
          quiz: activeQuiz ? { ...toPublicQuiz(activeQuiz), correctIndices: activeQuiz.correctIndices } : null,
          quizResults: computeQuizResults(activeQuiz, quizScores),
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
      students.set(id, { ws, name, handRaised: false, canDraw: false, lastQuestionAt: 0, pulse: null, lastPulseAt: 0 });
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
        myPulse: null,
        quiz: toPublicQuiz(activeQuiz),
        quizResults: activeQuiz?.revealed ? computeQuizResults(activeQuiz, quizScores) : null,
        myQuizChoices: activeQuiz?.answers.get(id)?.choices ?? null,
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
          board = {
            page: msg.page,
            pageIdx: msg.pageIdx,
            pageCount: msg.pageCount,
            view: msg.view,
            docPreview: msg.docPreview ?? null,
          };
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
        case "pulse_reset": {
          for (const st of students.values()) {
            st.pulse = null;
          }
          broadcastToStudents({ type: "my_pulse", value: null });
          flushPulseStats(true);
          break;
        }
        case "quiz_start": {
          const quiz = sanitizeQuizStart(msg, newId("qz-"));
          if (!quiz) break;
          activeQuiz = quiz;
          broadcastToStudents({ type: "quiz_start", quiz: toPublicQuiz(activeQuiz) });
          send(teacher, {
            type: "quiz_state",
            quiz: toPublicQuiz(activeQuiz),
            results: computeQuizResults(activeQuiz, quizScores),
          });
          break;
        }
        case "quiz_reveal": {
          if (!activeQuiz || (msg.id && msg.id !== activeQuiz.id)) break;
          const revealed = revealQuiz(
            activeQuiz,
            msg.correctIndices ?? msg.correctIndex,
            msg.explanations ?? (msg.explanation ? [msg.explanation] : undefined),
            quizScores
          );
          if (!revealed) break;
          const results = computeQuizResults(activeQuiz, quizScores);
          broadcastAll({ type: "quiz_reveal", quiz: toPublicQuiz(activeQuiz), results });
          break;
        }
        case "quiz_clear": {
          activeQuiz = null;
          broadcastAll({ type: "quiz_clear" });
          break;
        }
      }
      return;
    }

    // ---------- Student messages ----------
    if (msg.type !== "draw" && msg.type !== "rtc" && raw.length > MAX_STUDENT_SMALL_MESSAGE_BYTES) return;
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
      case "pulse": {
        if (!isValidPulseValue(msg.value)) break;
        const now = Date.now();
        if (!canChangePulse(s.lastPulseAt, now, PULSE_COOLDOWN_MS)) {
          send(ws, { type: "notice", message: "Patientez 1 seconde avant de changer d'état." });
          break;
        }
        s.lastPulseAt = now;
        s.pulse = msg.value;
        send(ws, { type: "my_pulse", value: s.pulse });
        schedulePulseBroadcast();
        break;
      }
      case "quiz_answer": {
        if (!activeQuiz || msg.id !== activeQuiz.id) break;
        const payloadChoices = Array.isArray(msg.choices) ? msg.choices : msg.index;
        const res = recordQuizAnswer(activeQuiz, me.id, s.name, payloadChoices);
        if (!res.ok) break;
        send(ws, { type: "quiz_answer_ack", id: activeQuiz.id, choices: res.choices });
        send(teacher, { type: "quiz_results", results: computeQuizResults(activeQuiz, quizScores) });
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
    const leaving = students.get(me.id);
    students.delete(me.id);
    if (leaving?.pulse) schedulePulseBroadcast();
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
