// Live class client: talks to the local classroom server (server/index.js) over
// the /live WebSocket. Used by the teacher board (liveTeacher singleton below)
// and by the student page (LiveConnection directly).

import type { CanvasObject, StudioPage } from "@/components/whiteboard/studioTypes";

export interface LiveStudent {
  id: string;
  name: string;
  handRaised: boolean;
  canDraw: boolean;
}

export interface LiveQuestion {
  id: string;
  studentId: string;
  name: string;
  text: string;
  time: number;
  answered: boolean;
}

/** The part of the board the teacher currently sees, in world coordinates. */
export interface BoardView {
  width: number;
  height: number;
  scale: number;
  x: number;
  y: number;
}

export interface BoardDocPreview {
  id: string;
  title: string;
  pageNum: number;
  numPages: number;
  src: string;
}

export interface BoardSnapshot {
  page: StudioPage;
  pageIdx: number;
  pageCount: number;
  view: BoardView;
  docPreview?: BoardDocPreview | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LiveMessage = { type: string; [key: string]: any };

export type ConnectionStatus = "idle" | "connecting" | "open" | "closed";

/** The server lives on the same host as the page (Vite proxies /live in dev). */
function liveUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/live`;
}

/**
 * A WebSocket that sends `join` on every (re)connect and reconnects with
 * backoff until stop() is called.
 */
export class LiveConnection {
  private ws: WebSocket | null = null;
  private stopped = true;
  private retryMs = 1000;
  private retryTimer: number | null = null;
  status: ConnectionStatus = "idle";

  constructor(
    private joinMessage: LiveMessage,
    private onMessage: (msg: LiveMessage) => void,
    private onStatus: (status: ConnectionStatus) => void
  ) {}

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.ws?.close();
    this.ws = null;
    this.setStatus("idle");
  }

  send(msg: LiveMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private setStatus(status: ConnectionStatus) {
    this.status = status;
    this.onStatus(status);
  }

  private open() {
    this.setStatus("connecting");
    const ws = new WebSocket(liveUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.retryMs = 1000;
      ws.send(JSON.stringify(this.joinMessage));
      this.setStatus("open");
    };
    ws.onmessage = (ev) => {
      try {
        this.onMessage(JSON.parse(ev.data));
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      this.setStatus("closed");
      this.retryTimer = window.setTimeout(() => this.open(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 8000);
    };
  }
}

/* ==================== Teacher side ==================== */

export type PulseValue = "ok" | "half" | "lost";

export interface PulseStats {
  ok: number;
  half: number;
  lost: number;
  total: number;
}

export interface LiveQuizQuestionItem {
  question: string;
  choices: string[];
}

export interface LiveQuizState {
  id: string;
  questions: LiveQuizQuestionItem[];
  durationSec: 15 | 30 | 60 | 120;
  startedAt: number;
  endsAt: number;
  revealed: boolean;
  showLeaderboard: boolean;
  correctIndices?: number[] | null;
  explanations?: string[];
}

export interface LiveQuizLeaderboardEntry {
  name: string;
  correctCount: number;
  totalTimeMs: number;
}

export interface LiveQuizResults {
  id: string;
  questionCounts: number[][];
  totalAnswers: number;
  revealed: boolean;
  correctIndices?: number[] | null;
  explanations?: string[];
  leaderboard?: LiveQuizLeaderboardEntry[];
}

export interface TeacherLiveState {
  status: ConnectionStatus;
  error: string | null;
  lanAddresses: string[];
  students: LiveStudent[];
  questions: LiveQuestion[];
  cameraOn: boolean;
  pulseStats: PulseStats;
  quiz: LiveQuizState | null;
  quizResults: LiveQuizResults | null;
}

type StudentDrawHandler = (pageId: string | undefined, obj: CanvasObject, studentName: string) => void;

const BOARD_THROTTLE_MS = 120;

class LiveTeacher {
  private conn: LiveConnection | null = null;
  private listeners = new Set<(s: TeacherLiveState) => void>();
  private drawHandlers = new Set<StudentDrawHandler>();
  private state: TeacherLiveState = {
    status: "idle",
    error: null,
    lanAddresses: [],
    students: [],
    questions: [],
    cameraOn: false,
    pulseStats: { ok: 0, half: 0, lost: 0, total: 0 },
    quiz: null,
    quizResults: null,
  };

  // Board publishing (throttled, images sent once per id).
  private latestBoard: BoardSnapshot | null = null;
  private boardTimer: number | null = null;
  private lastBoardSentAt = 0;
  private sentImageSrc = new Map<string, string>();

  // Camera streaming: one RTCPeerConnection per student.
  private stream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();

  getState() {
    return this.state;
  }

  subscribe(fn: (s: TeacherLiveState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  onStudentDraw(fn: StudentDrawHandler): () => void {
    this.drawHandlers.add(fn);
    return () => this.drawHandlers.delete(fn);
  }

  private update(patch: Partial<TeacherLiveState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn(this.state));
  }

  get isLive() {
    return this.conn !== null;
  }

  start() {
    if (this.conn) return;
    this.update({ error: null });
    this.conn = new LiveConnection(
      { type: "join", role: "teacher" },
      (msg) => this.handle(msg),
      (status) => {
        this.update({ status });
        if (status !== "open") this.closeAllPeers();
      }
    );
    this.conn.start();
  }

  stop() {
    this.stopCamera();
    this.conn?.stop();
    this.conn = null;
    this.update({
      status: "idle",
      students: [],
      lanAddresses: [],
      pulseStats: { ok: 0, half: 0, lost: 0, total: 0 },
      quiz: null,
      quizResults: null,
    });
  }

  private handle(msg: LiveMessage) {
    switch (msg.type) {
      case "welcome":
        this.sentImageSrc.clear();
        this.update({
          lanAddresses: msg.lanAddresses ?? [],
          questions: msg.questions ?? [],
          pulseStats: msg.pulseStats ?? { ok: 0, half: 0, lost: 0, total: 0 },
          quiz: msg.quiz ?? null,
          quizResults: msg.quizResults ?? null,
          error: null,
        });
        if (this.latestBoard) this.flushBoard();
        if (this.stream) this.conn?.send({ type: "camera", on: true });
        break;
      case "pulse_stats":
        this.update({ pulseStats: msg.stats ?? { ok: 0, half: 0, lost: 0, total: 0 } });
        break;
      case "quiz_state":
        this.update({ quiz: msg.quiz ?? null, quizResults: msg.results ?? null });
        break;
      case "quiz_results":
        this.update({ quizResults: msg.results ?? null });
        break;
      case "quiz_reveal":
        this.update({ quiz: msg.quiz ?? this.state.quiz, quizResults: msg.results ?? this.state.quizResults });
        break;
      case "quiz_clear":
        this.update({ quiz: null, quizResults: null });
        break;
      case "roster": {
        const students: LiveStudent[] = msg.students ?? [];
        this.update({ students });
        this.syncPeers(students);
        break;
      }
      case "questions":
        this.update({ questions: msg.questions ?? [] });
        break;
      case "draw":
        this.drawHandlers.forEach((fn) => fn(msg.pageId, msg.object, msg.name));
        break;
      case "rtc":
        void this.handleRtc(msg.from, msg.data);
        break;
      case "error":
        this.update({ error: msg.message ?? "Erreur" });
        if (msg.code === "teacher_forbidden" || msg.code === "replaced") this.stop();
        break;
    }
  }

  /* ----- Board ----- */

  publishBoard(snapshot: BoardSnapshot) {
    this.latestBoard = snapshot;
    if (!this.conn || this.boardTimer !== null) return;
    const wait = Math.max(0, BOARD_THROTTLE_MS - (Date.now() - this.lastBoardSentAt));
    this.boardTimer = window.setTimeout(() => {
      this.boardTimer = null;
      this.flushBoard();
    }, wait);
  }

  private flushBoard() {
    const snap = this.latestBoard;
    if (!snap || !this.conn) return;
    // Strip image data from the snapshot; send each image's src only when new.
    const assets: Record<string, string> = {};
    const objects = snap.page.objects.map((o) => {
      if (o.kind !== "image") return o;
      if (this.sentImageSrc.get(o.id) !== o.src) {
        assets[o.id] = o.src;
        this.sentImageSrc.set(o.id, o.src);
      }
      return { ...o, src: "" };
    });
    let docPreview = snap.docPreview ?? null;
    if (docPreview && docPreview.src) {
      if (this.sentImageSrc.get(docPreview.id) !== docPreview.src) {
        assets[docPreview.id] = docPreview.src;
        this.sentImageSrc.set(docPreview.id, docPreview.src);
      }
      docPreview = { ...docPreview, src: "" };
    }
    const sent = this.conn.send({
      type: "board",
      page: { ...snap.page, objects },
      pageIdx: snap.pageIdx,
      pageCount: snap.pageCount,
      view: snap.view,
      docPreview,
      assets: Object.keys(assets).length ? assets : undefined,
    });
    if (!sent) this.sentImageSrc.clear();
    this.lastBoardSentAt = Date.now();
  }

  /* ----- Permissions & questions ----- */

  grant(studentId: string) {
    this.conn?.send({ type: "grant", studentId });
  }
  deny(studentId: string) {
    this.conn?.send({ type: "deny", studentId });
  }
  revoke(studentId: string) {
    this.conn?.send({ type: "revoke", studentId });
  }
  revokeAll() {
    this.conn?.send({ type: "revoke_all" });
  }
  setAnswered(questionId: string, answered: boolean) {
    this.conn?.send({ type: answered ? "answer" : "unanswer", questionId });
  }
  clearQuestions() {
    this.conn?.send({ type: "clear_questions" });
  }
  resetPulse() {
    this.conn?.send({ type: "pulse_reset" });
  }
  startQuiz(payload: {
    questions: Array<{ question: string; choices: string[]; explanation?: string }>;
    durationSec: 15 | 30 | 60 | 120;
    showLeaderboard?: boolean;
  }) {
    this.conn?.send({ type: "quiz_start", ...payload });
  }
  revealQuiz(id: string, correctIndices: number[], explanations?: string[]) {
    this.conn?.send({ type: "quiz_reveal", id, correctIndices, explanations });
  }
  clearQuiz() {
    this.conn?.send({ type: "quiz_clear" });
  }

  /* ----- Camera (WebRTC, teacher sends, students receive) ----- */

  async startCamera(existingVideo: HTMLVideoElement | null): Promise<void> {
    if (this.stream) return;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      } catch {
        // Camera busy (e.g. used by vision): share the vision engine's stream.
        const src = existingVideo?.srcObject;
        if (src instanceof MediaStream) stream = new MediaStream(src.getVideoTracks().map((t) => t.clone()));
      }
    }
    if (!stream) throw new Error("Caméra indisponible");
    this.stream = stream;
    this.update({ cameraOn: true });
    this.conn?.send({ type: "camera", on: true });
    this.syncPeers(this.state.students);
  }

  stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.closeAllPeers();
    this.conn?.send({ type: "camera", on: false });
    this.update({ cameraOn: false });
  }

  getLocalStream() {
    return this.stream;
  }

  private closeAllPeers() {
    this.peers.forEach((pc) => pc.close());
    this.peers.clear();
  }

  /** Open a call to every connected student, close calls of students who left. */
  private syncPeers(students: LiveStudent[]) {
    const ids = new Set(students.map((s) => s.id));
    for (const [id, pc] of this.peers) {
      if (!ids.has(id)) {
        pc.close();
        this.peers.delete(id);
      }
    }
    if (!this.stream) return;
    for (const id of ids) {
      if (!this.peers.has(id)) void this.callStudent(id);
    }
  }

  private async callStudent(studentId: string) {
    const stream = this.stream;
    if (!stream) return;
    // No STUN/TURN: students are on the same local network.
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.peers.set(studentId, pc);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.onicecandidate = (ev) => {
      if (ev.candidate) this.conn?.send({ type: "rtc", to: studentId, data: { candidate: ev.candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && this.peers.get(studentId) === pc) {
        pc.close();
        this.peers.delete(studentId);
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.conn?.send({ type: "rtc", to: studentId, data: { sdp: pc.localDescription } });
  }

  private async handleRtc(from: string, data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    const pc = this.peers.get(from);
    if (!pc) return;
    try {
      if (data.sdp) await pc.setRemoteDescription(data.sdp);
      if (data.candidate) await pc.addIceCandidate(data.candidate);
    } catch {
      // stale signaling for a closed call
    }
  }
}

export const liveTeacher = new LiveTeacher();
