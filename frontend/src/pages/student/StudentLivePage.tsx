import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layer, Line, Stage } from "react-konva";
import type Konva from "konva";
import {
  CheckCircle2,
  Hand,
  MessageCircleQuestion,
  Pen,
  Radio,
  Send,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import { BoardObject } from "@/components/whiteboard/BoardRenderer";
import { Button, Input, Toast } from "@/components/ui/DesignSystem";
import {
  BoardSnapshot,
  ConnectionStatus,
  LiveConnection,
  LiveMessage,
  LiveQuestion,
  LiveQuizResults,
  LiveQuizState,
  PulseValue,
} from "@/services/liveClass";

// Student live view: follow the teacher's board and camera, ask questions,
// and ask permission to write on the board.

const NAME_KEY = "sc_live_student_name";
const STUDENT_COLORS = ["#1e1e1e", "#1971c2", "#e03131", "#6741d9"];

interface PendingStroke {
  points: number[];
  color: string;
  strokeWidth: number;
}

export const StudentLivePage: React.FC = () => {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [joined, setJoined] = useState(false);

  if (!joined) {
    return (
      <JoinScreen
        name={name}
        onNameChange={setName}
        onJoin={() => {
          try {
            localStorage.setItem(NAME_KEY, name.trim());
          } catch {
            // private mode: name just won't be remembered
          }
          setJoined(true);
        }}
      />
    );
  }
  return <LiveClassroom name={name.trim()} />;
};

const JoinScreen: React.FC<{ name: string; onNameChange: (v: string) => void; onJoin: () => void }> = ({
  name,
  onNameChange,
  onJoin,
}) => (
  <div className="min-h-screen bg-[#0B192E] text-white flex items-center justify-center p-4">
    <form
      className="w-full max-w-md rounded-3xl bg-[#132644] border border-white/15 p-6 shadow-2xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onJoin();
      }}
    >
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
          <Radio className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold">Smart Classroom — Cours en direct</h1>
          <p className="text-xs text-slate-300">Suivez le tableau et posez vos questions</p>
        </div>
      </div>
      <Input
        label="Votre nom"
        placeholder="Ex: Benali Amina"
        value={name}
        maxLength={40}
        autoFocus
        onChange={(e) => onNameChange(e.target.value)}
      />
      <Button type="submit" variant="primary" className="w-full" disabled={!name.trim()}>
        Rejoindre le cours
      </Button>
    </form>
  </div>
);

const LiveClassroom: React.FC<{ name: string }> = ({ name }) => {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [myId, setMyId] = useState<string | null>(null);
  const [teacherOnline, setTeacherOnline] = useState(false);
  const [board, setBoard] = useState<BoardSnapshot | null>(null);
  const [assets, setAssets] = useState<Record<string, string>>({});
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [handRaised, setHandRaised] = useState(false);
  const [canDraw, setCanDraw] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [myPulse, setMyPulse] = useState<PulseValue | null>(null);
  const [quiz, setQuiz] = useState<LiveQuizState | null>(null);
  const [selectedChoices, setSelectedChoices] = useState<number[]>([]);
  const [submittedChoices, setSubmittedChoices] = useState<number[] | null>(null);
  const [quizResults, setQuizResults] = useState<LiveQuizResults | null>(null);
  const [quizDismissedId, setQuizDismissedId] = useState<string | null>(null);
  const [quizNowMs, setQuizNowMs] = useState(Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);

  const connRef = useRef<LiveConnection | null>(null);
  const teacherIdRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const hasVideo = remoteStream !== null;
  const [muted, setMuted] = useState(true);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const closePeer = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    setRemoteStream(null);
  }, []);

  // Answer the teacher's camera call (WebRTC).
  const handleRtc = useCallback(
    async (from: string, data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      teacherIdRef.current = from;
      try {
        if (data.sdp?.type === "offer") {
          closePeer();
          const pc = new RTCPeerConnection({ iceServers: [] });
          pcRef.current = pc;
          pc.ontrack = (ev) => {
            if (ev.streams[0]) setRemoteStream(ev.streams[0]);
          };
          pc.onicecandidate = (ev) => {
            if (ev.candidate) connRef.current?.send({ type: "rtc", to: from, data: { candidate: ev.candidate.toJSON() } });
          };
          await pc.setRemoteDescription(data.sdp);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          connRef.current?.send({ type: "rtc", to: from, data: { sdp: pc.localDescription } });
        } else if (data.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(data.candidate);
        }
      } catch {
        // a newer offer replaced this call
      }
    },
    [closePeer]
  );

  useEffect(() => {
    const onMessage = (msg: LiveMessage) => {
      switch (msg.type) {
        case "welcome":
          setMyId(msg.id);
          setTeacherOnline(Boolean(msg.teacherOnline));
          teacherIdRef.current = msg.teacherId ?? null;
          setBoard(msg.board ?? null);
          setAssets(msg.assets ?? {});
          setQuestions(msg.questions ?? []);
          setCameraOn(Boolean(msg.cameraOn));
          setMyPulse(msg.myPulse ?? null);
          setQuiz(msg.quiz ?? null);
          setQuizResults(msg.quizResults ?? null);
          if (msg.myQuizChoices) setSubmittedChoices(msg.myQuizChoices);
          else if (msg.quiz) setSelectedChoices(msg.quiz.questions.map(() => -1));
          break;
        case "my_pulse":
          setMyPulse(msg.value ?? null);
          break;
        case "quiz_start":
          setQuiz(msg.quiz ?? null);
          setSelectedChoices((msg.quiz?.questions ?? []).map(() => -1));
          setSubmittedChoices(null);
          setQuizResults(null);
          setQuizDismissedId(null);
          break;
        case "quiz_answer_ack":
          setSubmittedChoices(Array.isArray(msg.choices) ? msg.choices : null);
          break;
        case "quiz_reveal":
          setQuiz(msg.quiz ?? null);
          setQuizResults(msg.results ?? null);
          setQuizDismissedId(null);
          break;
        case "quiz_clear":
          setQuiz(null);
          setSelectedChoices([]);
          setSubmittedChoices(null);
          setQuizResults(null);
          setQuizDismissedId(null);
          break;
        case "teacher":
          setTeacherOnline(Boolean(msg.online));
          if (msg.id) teacherIdRef.current = msg.id;
          if (!msg.online) {
            setCanDraw(false);
            setHandRaised(false);
          }
          break;
        case "board":
          if (msg.assets) setAssets((prev) => ({ ...prev, ...msg.assets }));
          setBoard({
            page: msg.page,
            pageIdx: msg.pageIdx,
            pageCount: msg.pageCount,
            view: msg.view,
            docPreview: msg.docPreview ?? null,
          });
          setPending([]);
          break;
        case "you":
          setHandRaised(Boolean(msg.handRaised));
          setCanDraw((prev) => {
            if (!prev && msg.canDraw) showToast("Vous pouvez écrire au tableau ✏️");
            if (prev && !msg.canDraw) showToast("Le professeur a repris la main");
            return Boolean(msg.canDraw);
          });
          break;
        case "questions":
          setQuestions(msg.questions ?? []);
          break;
        case "camera":
          setCameraOn(Boolean(msg.on));
          if (!msg.on) closePeer();
          break;
        case "rtc":
          void handleRtc(msg.from, msg.data);
          break;
        case "notice":
          showToast(msg.message);
          break;
        case "error":
          setFatal(msg.message ?? "Erreur");
          break;
      }
    };
    const conn = new LiveConnection({ type: "join", role: "student", name }, onMessage, (s) => {
      setStatus(s);
      if (s !== "open") closePeer();
    });
    connRef.current = conn;
    conn.start();
    return () => {
      conn.stop();
      closePeer();
    };
  }, [name, handleRtc, closePeer, showToast]);

  // Attach the teacher's stream once the <video> element is on screen.
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = remoteStream;
  }, [remoteStream, cameraOn]);

  // Countdown timer for active quick quiz
  useEffect(() => {
    if (!quiz || quiz.revealed) return;
    const id = window.setInterval(() => setQuizNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [quiz]);

  /* ----- Questions ----- */
  const [questionText, setQuestionText] = useState("");
  const sendQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    const text = questionText.trim();
    if (!text) return;
    if (connRef.current?.send({ type: "question", text })) {
      setQuestionText("");
      showToast("Question envoyée au professeur");
    }
  };

  /* ----- Board fit: show exactly what the teacher sees ----- */
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [wrapSize, setWrapSize] = useState({ width: 320, height: 240 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) setWrapSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useMemo(() => {
    const v = board?.view ?? { width: 960, height: 580, scale: 1, x: 0, y: 0 };
    const worldW = v.width / v.scale;
    const worldH = v.height / v.scale;
    const left = -v.x / v.scale;
    const top = -v.y / v.scale;
    const s = Math.min(wrapSize.width / worldW, wrapSize.height / worldH);
    return {
      scale: s,
      x: -left * s + (wrapSize.width - worldW * s) / 2,
      y: -top * s + (wrapSize.height - worldH * s) / 2,
    };
  }, [board?.view, wrapSize]);

  /* ----- Drawing (only when the teacher granted permission) ----- */
  const [penColor, setPenColor] = useState(STUDENT_COLORS[1]);
  const [pending, setPending] = useState<PendingStroke[]>([]);
  const [current, setCurrent] = useState<PendingStroke | null>(null);

  const toWorld = (stage: Konva.Stage | null) => {
    const p = stage?.getPointerPosition();
    if (!p) return null;
    return { x: (p.x - fit.x) / fit.scale, y: (p.y - fit.y) / fit.scale };
  };
  const onDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (!canDraw) return;
    const w = toWorld(e.target.getStage());
    if (w) setCurrent({ points: [w.x, w.y], color: penColor, strokeWidth: 4 });
  };
  const onMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (!current) return;
    const w = toWorld(e.target.getStage());
    if (w) setCurrent({ ...current, points: [...current.points, w.x, w.y] });
  };
  const onUp = () => {
    if (!current) return;
    const stroke = current.points.length >= 4 ? current : { ...current, points: [...current.points, current.points[0] + 0.5, current.points[1]] };
    setCurrent(null);
    setPending((p) => [...p, stroke]);
    connRef.current?.send({
      type: "draw",
      pageId: board?.page.id,
      object: { kind: "stroke", points: stroke.points, color: stroke.color, strokeWidth: stroke.strokeWidth },
    });
  };

  const live = status === "open";

  if (fatal) {
    return (
      <div className="min-h-screen bg-[#0B192E] text-white flex items-center justify-center p-6 text-center">
        <p>{fatal}</p>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#0B192E] text-white flex flex-col">
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
          live && teacherOnline ? "bg-rose-500/20 text-rose-300" : "bg-white/10 text-slate-300"
        }`}>
          {live ? <span className={`w-2 h-2 rounded-full ${teacherOnline ? "bg-rose-400 animate-pulse" : "bg-slate-400"}`} /> : <WifiOff className="w-3.5 h-3.5" />}
          {!live ? "Reconnexion…" : teacherOnline ? "EN DIRECT" : "Professeur absent"}
        </span>
        <div className="min-w-0 flex-1 truncate text-sm text-slate-200">
          {board ? `${board.page.title} · page ${board.pageIdx + 1}/${board.pageCount}` : "Cours en direct"}
        </div>
        <span className="hidden sm:block text-xs text-slate-400 truncate max-w-[30%]">{name}</span>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3">
        {/* Document partagé (si le prof a un PDF ouvert en mode double) */}
        {board?.docPreview && (assets[board.docPreview.id] || board.docPreview.src) && (
          <section className="lg:w-[42%] flex flex-col rounded-2xl overflow-hidden bg-[#132644] border border-white/10">
            <div className="flex items-center justify-between px-3 py-2 text-xs border-b border-white/10">
              <span className="font-semibold truncate">{board.docPreview.title}</span>
              <span className="text-slate-300 shrink-0">
                Page {board.docPreview.pageNum}/{board.docPreview.numPages}
              </span>
            </div>
            <div className="flex-1 min-h-[220px] max-h-[45vh] lg:max-h-none overflow-auto bg-slate-900 flex items-start justify-center p-2">
              <img
                src={assets[board.docPreview.id] || board.docPreview.src}
                alt={`${board.docPreview.title} page ${board.docPreview.pageNum}`}
                className="max-w-full h-auto rounded-lg shadow"
              />
            </div>
          </section>
        )}

        {/* Board */}
        <section className="relative flex-1 min-h-[55vh] lg:min-h-0 rounded-2xl overflow-hidden bg-white">
          <div ref={wrapRef} className="absolute inset-0" style={{ touchAction: canDraw ? "none" : "auto" }}>
            <Stage
              width={wrapSize.width}
              height={wrapSize.height}
              scaleX={fit.scale}
              scaleY={fit.scale}
              x={fit.x}
              y={fit.y}
              onMouseDown={onDown}
              onMouseMove={onMove}
              onMouseUp={onUp}
              onMouseLeave={onUp}
              onTouchStart={onDown}
              onTouchMove={onMove}
              onTouchEnd={onUp}
            >
              <Layer>
                {board?.page.objects.map((obj) => <BoardObject key={obj.id} obj={obj} assets={assets} />)}
                {[...pending, ...(current ? [current] : [])].map((s, i) => (
                  <Line
                    key={`pending-${i}`}
                    points={s.points}
                    stroke={s.color}
                    strokeWidth={s.strokeWidth}
                    tension={0.4}
                    lineCap="round"
                    lineJoin="round"
                    listening={false}
                  />
                ))}
              </Layer>
            </Stage>
          </div>
          {(!board || !teacherOnline) && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/80 text-slate-600 text-sm p-6 text-center">
              {live ? "En attente du professeur…" : "Connexion au serveur de la classe…"}
            </div>
          )}
          {canDraw && (
            <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-slate-900/85 px-2 py-1.5 shadow-lg">
              <Pen className="w-4 h-4 text-white mx-1" />
              {STUDENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Couleur ${c}`}
                  onClick={() => setPenColor(c)}
                  className={`w-7 h-7 rounded-full border-2 cursor-pointer ${penColor === c ? "border-white scale-110" : "border-transparent"}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          )}
        </section>

        {/* Side column: camera, permission, questions */}
        <aside className="lg:w-[340px] flex flex-col gap-3 min-h-0">
          {(cameraOn || hasVideo) && (
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-video">
              <video ref={videoRef} autoPlay playsInline muted={muted} className="w-full h-full object-cover" />
              {!hasVideo && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300 gap-2">
                  <Video className="w-4 h-4" /> Connexion à la caméra…
                </div>
              )}
              {hasVideo && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="absolute right-2 bottom-2 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  {muted ? "Activer le son" : "Couper le son"}
                </button>
              )}
            </div>
          )}

          {/* Write-on-board permission */}
          <div className="rounded-2xl bg-[#132644] border border-white/10 p-3">
            {canDraw ? (
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span className="flex-1 text-sm">Vous pouvez écrire au tableau</span>
                <Button size="sm" variant="secondary" onClick={() => connRef.current?.send({ type: "release" })}>
                  J'ai fini
                </Button>
              </div>
            ) : (
              <Button
                variant={handRaised ? "secondary" : "primary"}
                className="w-full"
                disabled={!live || !teacherOnline}
                onClick={() => connRef.current?.send({ type: "hand", raised: !handRaised })}
              >
                <Hand className="w-4 h-4" />
                {handRaised ? "Demande envoyée — annuler" : "Demander à écrire au tableau"}
              </Button>
            )}
          </div>

          {/* Questions */}
          <div className="flex-1 min-h-[220px] rounded-2xl bg-[#132644] border border-white/10 p-3 flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <MessageCircleQuestion className="w-4 h-4 text-sky-300" /> Questions
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
              {questions.length === 0 && <p className="text-xs text-slate-400">Aucune question pour l'instant.</p>}
              {[...questions].reverse().map((q) => (
                <div
                  key={q.id}
                  className={`rounded-xl p-2.5 text-sm ${q.studentId === myId ? "bg-sky-500/15 border border-sky-400/30" : "bg-white/5"}`}
                >
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-0.5">
                    <span className="font-semibold text-slate-200 truncate">{q.studentId === myId ? "Vous" : q.name}</span>
                    {q.answered && <span className="text-emerald-300">✓ répondue</span>}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{q.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={sendQuestion} className="flex gap-2">
              <input
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                maxLength={500}
                placeholder="Poser une question…"
                disabled={!live}
                className="flex-1 min-w-0 rounded-lg bg-[#0B192E] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
              <Button type="submit" variant="primary" aria-label="Envoyer la question" disabled={!live || !questionText.trim()}>
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </div>
        </aside>
      </div>

      {/* 1. Compris / pas compris (gros boutons tactiles >= 56px en bas) */}
      <footer className="px-3 pb-3 pt-1 border-t border-white/10 bg-[#0B192E]">
        {!live && (
          <p className="text-center text-xs text-amber-300 mb-2">Reconnexion…</p>
        )}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              {
                val: "lost" as const,
                label: "Je suis perdu",
                activeClass: "bg-rose-600 border-rose-300 text-white",
                idleClass: "bg-rose-500/15 border-rose-400/30 text-rose-100",
              },
              {
                val: "half" as const,
                label: "À moitié",
                activeClass: "bg-amber-500 border-amber-200 text-slate-950",
                idleClass: "bg-amber-500/15 border-amber-400/30 text-amber-100",
              },
              {
                val: "ok" as const,
                label: "Compris",
                activeClass: "bg-emerald-600 border-emerald-300 text-white",
                idleClass: "bg-emerald-500/15 border-emerald-400/30 text-emerald-100",
              },
            ] as const
          ).map((item) => {
            const active = myPulse === item.val;
            return (
              <button
                key={item.val}
                type="button"
                disabled={!live || !teacherOnline}
                onClick={() => connRef.current?.send({ type: "pulse", value: item.val })}
                className={`min-h-[56px] px-2 py-2 rounded-2xl border-2 text-sm font-bold leading-tight text-center transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  active ? item.activeClass : item.idleClass
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </footer>

      {/* 2. Quiz éclair plein écran (toutes les questions du quiz) */}
      {quiz && quizDismissedId !== quiz.id && (() => {
        const remainingSec = Math.max(0, Math.ceil((quiz.endsAt - quizNowMs) / 1000));
        const revealed = Boolean(quiz.revealed);
        const expired = !revealed && remainingSec <= 0;
        const correctIndices = quiz.correctIndices ?? quizResults?.correctIndices ?? [];
        const explanations = quiz.explanations ?? quizResults?.explanations ?? [];
        const allAnswered =
          selectedChoices.length === quiz.questions.length &&
          selectedChoices.every((c) => c >= 0 && c < 4);
        const totalCorrect =
          revealed && submittedChoices
            ? quiz.questions.reduce(
                (acc, _, i) => acc + (submittedChoices[i] === correctIndices[i] ? 1 : 0),
                0
              )
            : 0;

        return (
          <div className="fixed inset-0 z-50 bg-[#0B192E] text-white flex flex-col p-4 overflow-y-auto">
            <div className="max-w-lg w-full mx-auto flex-1 flex flex-col gap-4 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 text-sky-200 px-3 py-1 text-xs font-bold">
                  Quiz éclair · {quiz.questions.length} question{quiz.questions.length > 1 ? "s" : ""}
                </span>
                <span className="text-sm font-mono font-bold text-amber-300">
                  {revealed ? "Résultats" : !live ? "Reconnexion…" : expired ? "Temps écoulé" : `${remainingSec} s`}
                </span>
              </div>

              {revealed && (
                <div className="rounded-2xl border border-emerald-400/50 bg-emerald-500/15 p-3 text-center">
                  <div className="font-bold text-base">
                    {submittedChoices
                      ? `Votre score : ${totalCorrect} / ${quiz.questions.length}`
                      : "Quiz terminé — Voici la correction"}
                  </div>
                </div>
              )}

              <div className="space-y-5">
                {quiz.questions.map((q, qIdx) => {
                  const chosen = submittedChoices ? submittedChoices[qIdx] : selectedChoices[qIdx] ?? -1;
                  const corrIdx = correctIndices[qIdx];
                  const exp = explanations[qIdx];
                  const qRight = revealed && chosen === corrIdx;
                  return (
                    <div key={qIdx} className="rounded-2xl bg-[#132644] border border-white/10 p-4 space-y-3">
                      <h3 className="text-base font-bold leading-snug">
                        {qIdx + 1}. {q.question}
                      </h3>
                      <div className="space-y-2">
                        {q.choices.map((choice, cIdx) => {
                          const selected = chosen === cIdx;
                          const rightChoice = revealed && corrIdx === cIdx;
                          const wrongSelected = revealed && selected && !rightChoice;
                          return (
                            <button
                              key={cIdx}
                              type="button"
                              disabled={!live || revealed || expired || submittedChoices !== null}
                              onClick={() =>
                                setSelectedChoices((prev) => {
                                  const next = [...prev];
                                  next[qIdx] = cIdx;
                                  return next;
                                })
                              }
                              className={`w-full min-h-[56px] rounded-2xl border-2 px-4 py-2.5 text-left text-sm font-semibold flex items-center gap-3 transition cursor-pointer disabled:cursor-not-allowed ${
                                rightChoice
                                  ? "bg-emerald-600/30 border-emerald-400 text-white"
                                  : wrongSelected
                                  ? "bg-rose-600/30 border-rose-400 text-white"
                                  : selected
                                  ? "bg-sky-600/35 border-sky-400 text-white"
                                  : "bg-[#0B192E] border-white/15 text-white hover:border-white/40"
                              }`}
                            >
                              <span className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center font-bold shrink-0">
                                {String.fromCharCode(65 + cIdx)}
                              </span>
                              <span className="flex-1 break-words">{choice}</span>
                            </button>
                          );
                        })}
                      </div>
                      {revealed && (
                        <div className={`text-xs font-semibold ${chosen < 0 ? "text-slate-300" : qRight ? "text-emerald-300" : "text-rose-300"}`}>
                          {chosen < 0 ? "Pas de réponse" : qRight ? "✓ Bonne réponse !" : "✗ Mauvaise réponse"}
                          {exp ? <p className="text-slate-200 font-normal mt-1">{exp}</p> : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {!revealed && submittedChoices === null && (
                <Button
                  variant="primary"
                  className="w-full min-h-[56px]"
                  disabled={!live || expired || !allAnswered}
                  onClick={() => connRef.current?.send({ type: "quiz_answer", id: quiz.id, choices: selectedChoices })}
                >
                  {expired
                    ? "Temps écoulé — en attente du professeur…"
                    : allAnswered
                    ? "Envoyer mes réponses"
                    : `Répondez à toutes les questions (${selectedChoices.filter((c) => c >= 0).length}/${quiz.questions.length})`}
                </Button>
              )}

              {!revealed && submittedChoices !== null && (
                <p className="text-center text-sm text-sky-200 py-2">
                  Réponses envoyées ! En attente que le professeur autorise l’affichage des résultats…
                </p>
              )}

              {revealed && (
                <div className="space-y-3">
                  {quizResults?.leaderboard && quizResults.leaderboard.length > 0 && (
                    <div className="rounded-2xl border border-white/15 bg-[#132644] p-4 space-y-1.5 text-xs">
                      <div className="font-bold text-amber-300">Top 3</div>
                      {quizResults.leaderboard.map((e, i) => (
                        <div key={`${e.name}-${i}`} className="flex justify-between">
                          <span>
                            {i + 1}. {e.name}
                          </span>
                          <span>{e.correctCount} bonne(s)</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <Button
                    variant="secondary"
                    className="w-full min-h-[56px]"
                    onClick={() => setQuizDismissedId(quiz.id)}
                  >
                    Retour au tableau
                  </Button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <Toast message={toast} />
    </div>
  );
};
