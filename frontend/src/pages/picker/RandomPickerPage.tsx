import React, { useMemo, useRef, useState } from "react";
import { RotateCcw, Shuffle, Sparkles, Upload } from "lucide-react";
import {
  Button,
  Card,
  Input,
  Modal,
  Select,
  StatusBadge,
  Switch,
} from "@/components/ui/DesignSystem";
import { StudentService } from "@/services/mock/services";
import { Student } from "@/services/mock/types";
import { parseStudentsFile } from "@/utils/studentImport";

const WHEEL_COLORS = ["#0B1F3A", "#047857", "#1971C2", "#334155", "#0F766E", "#1E40AF"];

function cryptoRandomInt(maxExclusive: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % maxExclusive;
}

export const RandomPickerPage: React.FC = () => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [allStudents, setAllStudents] = useState<Student[]>(() => StudentService.list());
  const [nameInput, setNameInput] = useState("");
  const groups = ["all", ...Array.from(new Set(allStudents.map((s) => s.group)))];

  const [groupFilter, setGroupFilter] = useState("all");
  const [avoidPrevious, setAvoidPrevious] = useState(true);
  const [history, setHistory] = useState<Student[]>([]);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<Student | null>(null);

  const pool = useMemo(() => {
    const byGroup = allStudents.filter((s) => groupFilter === "all" || s.group === groupFilter);
    if (!avoidPrevious) return byGroup;
    const pickedIds = new Set(history.map((h) => h.id));
    const remaining = byGroup.filter((s) => !pickedIds.has(s.id));
    return remaining.length > 0 ? remaining : byGroup;
  }, [allStudents, groupFilter, avoidPrevious, history]);

  const handleSpin = () => {
    if (spinning || pool.length === 0) return;
    setSpinning(true);
    setWinner(null);

    const chosenIdx = cryptoRandomInt(pool.length);
    const chosen = pool[chosenIdx];
    const sliceDeg = 360 / pool.length;
    const targetCenter = chosenIdx * sliceDeg + sliceDeg / 2;
    const extraSpins = 4 * 360;
    const nextDeg = rotationDeg + extraSpins + (360 - (rotationDeg % 360)) + (360 - targetCenter);
    setRotationDeg(nextDeg);

    setTimeout(() => {
      setSpinning(false);
      setWinner(chosen);
      setHistory((prev) => [chosen, ...prev]);
    }, 3000);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Sélecteur Aléatoire d'Étudiants</h1>
            <StatusBadge tone="ok">crypto.getRandomValues</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">Roue grand format lisible en vidéoprojection.</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2">
          <Card>
            <div className="flex flex-col items-center space-y-6 py-4">
              {/* Pointer triangle */}
              <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-[var(--sc-danger)] -mb-3 z-10" />

              {/* Large SVG Wheel */}
              <div className="relative w-80 h-80 sm:w-96 sm:h-96">
                <svg
                  viewBox="0 0 200 200"
                  className="w-full h-full drop-shadow-md"
                  style={{
                    transform: `rotate(${rotationDeg}deg)`,
                    transition: spinning ? "transform 3s cubic-bezier(0.15, 0.85, 0.25, 1)" : "none",
                  }}
                >
                  {pool.map((st, idx) => {
                    const count = pool.length;
                    const angle = (2 * Math.PI) / count;
                    const startAngle = idx * angle - Math.PI / 2;
                    const endAngle = startAngle + angle;
                    const x1 = 100 + 96 * Math.cos(startAngle);
                    const y1 = 100 + 96 * Math.sin(startAngle);
                    const x2 = 100 + 96 * Math.cos(endAngle);
                    const y2 = 100 + 96 * Math.sin(endAngle);
                    const largeArc = angle > Math.PI ? 1 : 0;
                    const midAngle = startAngle + angle / 2;
                    const tx = 100 + 60 * Math.cos(midAngle);
                    const ty = 100 + 60 * Math.sin(midAngle);

                    return (
                      <g key={st.id}>
                        <path
                          d={`M100,100 L${x1},${y1} A96,96 0 ${largeArc},1 ${x2},${y2} Z`}
                          fill={WHEEL_COLORS[idx % WHEEL_COLORS.length]}
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        />
                        <text
                          x={tx}
                          y={ty}
                          fill="#FFFFFF"
                          fontSize="7.5"
                          fontWeight="600"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          transform={`rotate(${(midAngle * 180) / Math.PI}, ${tx}, ${ty})`}
                        >
                          {st.fullName.split(" ")[0]}
                        </text>
                      </g>
                    );
                  })}
                  <circle cx="100" cy="100" r="14" fill="#FFFFFF" stroke="#0B1F3A" strokeWidth="3" />
                </svg>
              </div>

              <Button variant="primary" size="lg" onClick={handleSpin} disabled={spinning || pool.length === 0} actionId="picker:spin">
                <Shuffle className="w-5 h-5" />
                <span>{spinning ? "Tirage en cours..." : "Lancer le tirage (Spin)"}</span>
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Liste des étudiants">
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parts = nameInput.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
                  if (parts.length === 0) return;
                  const added: Student[] = parts.map((fullName, i) => ({
                    id: `stu-${Date.now()}-${i}`,
                    matricule: `ETU-${allStudents.length + i + 1}`,
                    fullName,
                    group: "G1",
                    email: "",
                  }));
                  const next = [...allStudents, ...added];
                  StudentService.saveAll(next);
                  setAllStudents(next);
                  setNameInput("");
                }}
                className="flex gap-2"
              >
                <Input placeholder="Nom(s) séparés par virgule..." value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
                <Button type="submit" variant="primary">Ajouter</Button>
              </form>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const parsed = await parseStudentsFile(f);
                  if (parsed.length > 0) {
                    const next = [...allStudents, ...parsed];
                    StudentService.saveAll(next);
                    setAllStudents(next);
                  }
                }}
              />
              <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()}>
                <Upload className="w-4 h-4" /> Importer Excel / CSV
              </Button>
            </div>
          </Card>

          <Card title="Paramètres du tirage">
            <div className="space-y-4">
              <Select
                label="Groupe"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                options={groups.map((g) => ({ value: g, label: g === "all" ? "Tous les groupes" : `Groupe ${g}` }))}
              />
              <Switch label="Éviter les déjà tirés" checked={avoidPrevious} onChange={setAvoidPrevious} />
              <Button variant="secondary" className="w-full" onClick={() => setHistory([])} actionId="picker:reset">
                <RotateCcw className="w-4 h-4" /> Réinitialiser l'historique
              </Button>
            </div>
          </Card>

          <Card title={`Historique (${history.length})`}>
            {history.length === 0 ? (
              <p className="text-sm text-[var(--sc-text-secondary)]">Aucun étudiant tiré pour l'instant.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {history.map((h, i) => (
                  <div key={`${h.id}-${i}`} className="p-2 rounded-lg border border-[var(--sc-border)] flex justify-between text-sm">
                    <span className="font-medium">{h.fullName}</span>
                    <span className="text-xs text-[var(--sc-text-meta)]">{h.group}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal open={Boolean(winner)} onClose={() => setWinner(null)} title="Étudiant sélectionné">
        <div className="text-center py-6 space-y-4">
          <Sparkles className="w-12 h-12 mx-auto text-[var(--sc-accent)]" />
          <div className="text-3xl font-bold text-[var(--sc-text)]">{winner?.fullName}</div>
          <p className="text-[var(--sc-text-secondary)]">
            Matricule : {winner?.matricule} • Groupe {winner?.group}
          </p>
          <div className="flex justify-center gap-3 pt-2 sc-action-group">
            <Button variant="secondary" onClick={() => setWinner(null)}>
              Fermer
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setWinner(null);
                handleSpin();
              }}
            >
              Recommencer
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
