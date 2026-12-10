import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowLeft, ArrowRight, BookOpen, Calculator, Check, ChevronDown,
  Copy, Database, Download, FileSpreadsheet, GitBranch, Image as ImageIcon,
  Layers, Play, Plus, Save, Search, Sigma, Trash2, X, Zap,
} from "lucide-react";
import * as XLSX from "xlsx";
import { idbGetKV, idbSetKV } from "@/services/storage";
import { visionBridge } from "@/services/visionBridge";
import type { LessonToolBlock, LessonMode } from "@/components/whiteboard/studioTypes";

type ToolId = "dataset" | "pathfinding" | "sorting" | "matrix" | "image" | "calculator" | "equation" | "sql" | "logic";
export type LessonTemplate = {
  id: string;
  title: string;
  subject: string;
  blocks: LessonToolBlock[];
  createdAt: number;
  updatedAt: number;
};

const STORAGE_KEY = "smart_classroom_lesson_templates_v2";
const WORKING_DRAFT_KEY = `${STORAGE_KEY}_working_draft`;
const TOOLS: Array<{ id: ToolId; title: string; detail: string; icon: React.ReactNode }> = [
  { id: "dataset", title: "Dataset Explorer", detail: "Explore CSV data, statistics and distributions", icon: <Database size={17} /> },
  { id: "pathfinding", title: "Pathfinding", detail: "BFS, DFS, Dijkstra and A* on a grid", icon: <GitBranch size={17} /> },
  { id: "sorting", title: "Sorting Algorithms", detail: "Compare sorting algorithms step by step", icon: <Activity size={17} /> },
  { id: "matrix", title: "Matrix Operations", detail: "Addition, multiplication, transpose and determinant", icon: <Layers size={17} /> },
  { id: "image", title: "Image Processing", detail: "Apply pixel filters and edge detection", icon: <ImageIcon size={17} /> },
  { id: "calculator", title: "Interactive Calculator", detail: "Evaluate arithmetic expressions", icon: <Calculator size={17} /> },
  { id: "equation", title: "Equation Solver", detail: "Solve linear and quadratic equations", icon: <Sigma size={17} /> },
  { id: "sql", title: "SQL Playground", detail: "Run SELECT queries on sample tables", icon: <FileSpreadsheet size={17} /> },
  { id: "logic", title: "Logic Gates Simulator", detail: "Build truth tables with digital gates", icon: <Zap size={17} /> },
];
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const buttonClass = "inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--ml-border)] bg-[var(--ml-surface)] px-3 py-2 text-xs font-semibold text-[var(--ml-text)] transition hover:border-[var(--ml-primary)] disabled:cursor-not-allowed disabled:opacity-40";
const primaryClass = "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--ml-primary)] px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40";
const inputClass = "w-full rounded-xl border border-[var(--ml-border)] bg-[var(--ml-surface)] px-3 py-2 text-sm text-[var(--ml-text)] outline-none focus:border-[var(--ml-primary)]";
const panelClass = "rounded-2xl border border-[var(--ml-border)] bg-[var(--ml-surface)] p-3";
const labelClass = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--ml-muted)]";

function newBlock(toolId: ToolId): LessonToolBlock {
  const meta = TOOLS.find((tool) => tool.id === toolId)!;
  return { id: uid(), toolId, title: meta.title, mode: "exploration", difficulty: "beginner", showHints: true, challenge: "" };
}
function defaultLesson(): LessonTemplate {
  const now = Date.now();
  return { id: uid(), title: "Nouvelle leçon", subject: "Informatique", blocks: [], createdAt: now, updatedAt: now };
}
function parseNumberList(value: string): number[] {
  return value.split(/[\s,;]+/).filter(Boolean).map(Number);
}
function inverseNormalCdf(p: number): number {
  // Acklam's rational approximation for the standard normal quantile.
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q = Math.min(1 - 1e-12, Math.max(1e-12, p));
  if (q < 0.02425) {
    const r = Math.sqrt(-2 * Math.log(q));
    return (((((c[0]*r+c[1])*r+c[2])*r+c[3])*r+c[4])*r+c[5]) / ((((d[0]*r+d[1])*r+d[2])*r+d[3])*r+1);
  }
  if (q > 1 - 0.02425) {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    return -(((((c[0]*r+c[1])*r+c[2])*r+c[3])*r+c[4])*r+c[5]) / ((((d[0]*r+d[1])*r+d[2])*r+d[3])*r+1);
  }
  const r = q - 0.5, s = r * r;
  return (((((a[0]*s+a[1])*s+a[2])*s+a[3])*s+a[4])*s+a[5])*r / (((((b[0]*s+b[1])*s+b[2])*s+b[3])*s+b[4])*s+1);
}

function evaluateExpression(source: string): number {
  const tokens = source.match(/\d*\.?\d+|[()+\-*/^]/g) ?? [];
  if (tokens.join("") !== source.replace(/\s+/g, "")) throw new Error("Expression invalide");
  let index = 0;
  const parsePrimary = (): number => {
    const token = tokens[index++];
    if (token === "+") return parsePrimary();
    if (token === "-") return -parsePrimary();
    if (token === "(") {
      const value = parseAddSub();
      if (tokens[index++] !== ")") throw new Error("Parenthèse manquante");
      return value;
    }
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error("Nombre invalide");
    return value;
  };
  const parsePower = (): number => {
    let value = parsePrimary();
    if (tokens[index] === "^") { index++; value = value ** parsePower(); }
    return value;
  };
  const parseMulDiv = (): number => {
    let value = parsePower();
    while (tokens[index] === "*" || tokens[index] === "/") {
      const op = tokens[index++]; const right = parsePower();
      if (op === "/" && right === 0) throw new Error("Division par zéro");
      value = op === "*" ? value * right : value / right;
    }
    return value;
  };
  const parseAddSub = (): number => {
    let value = parseMulDiv();
    while (tokens[index] === "+" || tokens[index] === "-") {
      const op = tokens[index++]; const right = parseMulDiv();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };
  if (!tokens.length) throw new Error("Saisissez une expression");
  const result = parseAddSub();
  if (index !== tokens.length || !Number.isFinite(result)) throw new Error("Expression invalide");
  return result;
}

export const LessonToolFrame: React.FC<{ block: LessonToolBlock; children: React.ReactNode }> = ({ block, children }) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <div className="text-sm font-bold text-[var(--ml-text)]">{block.title}</div>
        <div className="text-[11px] text-[var(--ml-muted)]">{block.mode === "demonstration" ? "Démonstration guidée" : block.mode === "challenge" ? "Défi" : "Exploration libre"} · {block.difficulty}</div>
      </div>
      {block.mode === "challenge" && <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold text-amber-600">CHALLENGE</span>}
    </div>
    {block.mode === "challenge" && block.challenge && <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-[var(--ml-text)]">{block.challenge}</div>}
    {block.showHints && block.mode !== "challenge" && <div className="text-[10px] text-[var(--ml-muted)]">Explorez les commandes et observez comment les résultats évoluent.</div>}
    {children}
  </div>
);

const CalculatorTool: React.FC = () => {
  const [expression, setExpression] = useState("(12 + 8) / 4 * 3");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");
  const calculate = () => {
    try { setResult(String(Number(evaluateExpression(expression).toPrecision(12)))); setError(""); }
    catch (e) { setResult(null); setError(e instanceof Error ? e.message : "Erreur"); }
  };
  const keys = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "(", "+", ")", "^"];
  return <div className={panelClass}>
    <label className={labelClass}>Expression mathématique</label>
    <input className={inputClass + " font-mono text-lg"} data-hand-target="" value={expression} onChange={(e) => setExpression(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") calculate(); }} />
    <div className="mt-2 grid grid-cols-6 gap-1.5">{keys.map((key) => <button key={key} data-hand-target="" className={buttonClass} onClick={() => setExpression((v) => v + key)}>{key}</button>)}<button data-hand-target="" className={buttonClass} onClick={() => setExpression("")}>AC</button><button data-hand-target="" className={buttonClass} onClick={() => setExpression((v) => v.slice(0, -1))}>⌫</button></div>
    <button data-hand-target="" className={primaryClass + " mt-3 w-full"} onClick={calculate}>Calculer <ArrowRight size={14} /></button>
    {result !== null && <div className="mt-3 rounded-xl bg-emerald-500/10 p-3 text-right"><div className="text-[10px] uppercase text-emerald-600">Résultat</div><div className="font-mono text-2xl font-bold text-[var(--ml-text)]">{result}</div></div>}
    {error && <p className="mt-2 text-xs text-rose-500">{error}</p>}
  </div>;
};

const EquationTool: React.FC = () => {
  const [kind, setKind] = useState<"linear" | "quadratic">("quadratic");
  const [a, setA] = useState("1"); const [b, setB] = useState("-5"); const [c, setC] = useState("6");
  const [answer, setAnswer] = useState<string[]>([]);
  const solve = () => {
    const av = Number(a), bv = Number(b), cv = Number(c);
    if (![av, bv, cv].every(Number.isFinite)) { setAnswer(["Coefficients invalides."]); return; }
    if (kind === "linear") {
      if (av === 0) setAnswer([bv === 0 ? "Une infinité de solutions." : "Aucune solution."]);
      else setAnswer([`x = ${(-bv / av).toFixed(6).replace(/\.?0+$/, "")}`]);
      return;
    }
    if (av === 0) { setAnswer([bv === 0 ? "Équation dégénérée." : `Équation linéaire : x = ${(-cv / bv).toFixed(6)}`]); return; }
    const delta = bv * bv - 4 * av * cv;
    if (delta < 0) setAnswer([`Δ = ${delta}`, "Aucune racine réelle."]);
    else if (delta === 0) setAnswer([`Δ = 0`, `x = ${(-bv / (2 * av)).toFixed(6)}`]);
    else { const root = Math.sqrt(delta); setAnswer([`Δ = ${delta}`, `x₁ = ${((-bv - root) / (2 * av)).toFixed(6)}`, `x₂ = ${((-bv + root) / (2 * av)).toFixed(6)}`]); }
  };
  return <div className={panelClass}>
    <div className="mb-3 flex gap-2">{(["linear", "quadratic"] as const).map((v) => <button key={v} data-hand-target="" className={kind === v ? primaryClass : buttonClass} onClick={() => { setKind(v); setAnswer([]); }}>{v === "linear" ? "Linéaire · ax + b = 0" : "Quadratique · ax² + bx + c = 0"}</button>)}</div>
    <div className="grid grid-cols-3 gap-2">{[{v:a,s:setA,n:"a"},{v:b,s:setB,n:"b"},{v:c,s:setC,n:"c"}].slice(0, kind === "linear" ? 2 : 3).map((item) => <label key={item.n}><span className={labelClass}>Coefficient {item.n}</span><input data-hand-target="" className={inputClass} type="number" value={item.v} onChange={(e) => item.s(e.target.value)} /></label>)}</div>
    <div className="mt-2 rounded-xl bg-[var(--ml-bg)] p-3 text-center font-mono text-lg text-[var(--ml-text)]">{kind === "linear" ? `${a}x + ${b} = 0` : `${a}x² + ${b}x + ${c} = 0`}</div>
    <button data-hand-target="" className={primaryClass + " mt-3 w-full"} onClick={solve}>Résoudre</button>
    {answer.length > 0 && <div className="mt-3 space-y-1 rounded-xl bg-emerald-500/10 p-3">{answer.map((line) => <div key={line} className="font-mono text-sm text-[var(--ml-text)]">{line}</div>)}</div>}
  </div>;
};

const LogicTool: React.FC = () => {
  const [gate, setGate] = useState("AND"); const [a, setA] = useState(false); const [b, setB] = useState(true);
  const unary = gate === "NOT"; const output = gate === "NOT" ? !a : gate === "AND" ? a && b : gate === "OR" ? a || b : gate === "XOR" ? a !== b : gate === "NAND" ? !(a && b) : gate === "NOR" ? !(a || b) : gate === "XNOR" ? a === b : false;
  const gates = ["AND", "OR", "NOT", "XOR", "NAND", "NOR", "XNOR"];
  return <div className={panelClass}>
    <label className={labelClass}>Porte logique</label><div className="grid grid-cols-4 gap-1.5">{gates.map((g) => <button key={g} data-hand-target="" className={gate === g ? primaryClass : buttonClass} onClick={() => setGate(g)}>{g}</button>)}</div>
    <div className="my-4 flex items-center justify-center gap-5">
      <button data-hand-target="" onClick={() => setA((v) => !v)} className={`rounded-2xl px-5 py-4 font-mono text-xl font-bold ${a ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-700"}`}>A · {Number(a)}</button>
      {!unary && <button data-hand-target="" onClick={() => setB((v) => !v)} className={`rounded-2xl px-5 py-4 font-mono text-xl font-bold ${b ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-700"}`}>B · {Number(b)}</button>}
      <div className="text-center"><div className="text-[10px] text-[var(--ml-muted)]">SORTIE</div><div className={`mt-1 rounded-2xl px-6 py-4 font-mono text-3xl font-black ${output ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-700"}`}>{Number(output)}</div></div>
    </div>
    <div className="text-center text-xs text-[var(--ml-muted)]">{gate}({Number(a)}{unary ? "" : `, ${Number(b)}`}) = <b className="text-[var(--ml-text)]">{Number(output)}</b></div>
    <div className="mt-4"><div className={labelClass}>Table de vérité · {gate}</div><div className="overflow-hidden rounded-xl border border-[var(--ml-border)]"><table className="w-full text-center text-xs"><thead className="bg-[var(--ml-bg)]"><tr><th className="p-2">A</th>{!unary && <th>B</th>}<th>Sortie</th></tr></thead><tbody>{(unary ? [false,true].map((x)=>[x,false]) : [[false,false],[false,true],[true,false],[true,true]]).map(([x,y]) => { const out = gate === "NOT" ? !x : gate === "AND" ? x&&y : gate === "OR" ? x||y : gate === "XOR" ? x!==y : gate === "NAND" ? !(x&&y) : gate === "NOR" ? !(x||y) : x===y; return <tr key={`${x}-${y}`} className="border-t border-[var(--ml-border)]"><td className="p-2">{Number(x)}</td>{!unary && <td>{Number(y)}</td>}<td className="font-bold">{Number(out)}</td></tr>; })}</tbody></table></div></div>
  </div>;
};

const SqlTool: React.FC = () => {
  const initial = "SELECT name, age, grade FROM students WHERE age >= 20 ORDER BY grade DESC;";
  const [query, setQuery] = useState(initial); const [rows, setRows] = useState<Array<Record<string, string | number>>>([]); const [columns, setColumns] = useState<string[]>([]); const [message, setMessage] = useState("Exécutez une requête SELECT.");
  const tables: Record<string, Array<Record<string, string | number>>> = {
    students: [{id:1,name:"Amine",age:21,grade:15.5},{id:2,name:"Lina",age:19,grade:17},{id:3,name:"Yacine",age:22,grade:12.5},{id:4,name:"Meriem",age:20,grade:16},{id:5,name:"Nour",age:23,grade:18}],
    courses: [{id:1,name:"Algorithms",credits:5,semester:1},{id:2,name:"Databases",credits:4,semester:2},{id:3,name:"AI",credits:6,semester:2},{id:4,name:"Networks",credits:4,semester:1}],
  };
  const run = () => {
    try {
      const match = query.trim().replace(/;$/, "").match(/^SELECT\s+(.+?)\s+FROM\s+(students|courses)(?:\s+WHERE\s+([\w]+)\s*(=|!=|>=|<=|>|<|LIKE)\s*('?[^']*?'?|[\d.]+))?(?:\s+ORDER\s+BY\s+(\w+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i);
      if (!match) throw new Error("Syntaxe non prise en charge. Utilisez SELECT ... FROM ... [WHERE] [ORDER BY] [LIMIT].");
      const [, selectPart, tableName, whereCol, operator, rawValue, orderCol, orderDir, limitRaw] = match;
      let result = [...tables[tableName.toLowerCase()]];
      if (whereCol) {
        if (!(whereCol in tables[tableName.toLowerCase()][0])) throw new Error(`Colonne inconnue : ${whereCol}`);
        const valueText = rawValue.replace(/^'|'$/g, ""); const numeric = Number(valueText); const value: string | number = valueText !== "" && Number.isFinite(numeric) ? numeric : valueText;
        result = result.filter((row) => { const current = row[whereCol]; if (current === undefined) throw new Error(`Colonne inconnue : ${whereCol}`); if (operator.toUpperCase() === "LIKE") return String(current).toLowerCase().includes(String(value).replace(/%/g, "").toLowerCase()); if (operator === "=") return current == value; if (operator === "!=") return current != value; if (operator === ">") return Number(current) > Number(value); if (operator === "<") return Number(current) < Number(value); if (operator === ">=") return Number(current) >= Number(value); return Number(current) <= Number(value); });
      }
      if (orderCol) { if (!(orderCol in tables[tableName.toLowerCase()][0])) throw new Error(`Colonne inconnue : ${orderCol}`); result.sort((x,y) => x[orderCol] < y[orderCol] ? -1 : x[orderCol] > y[orderCol] ? 1 : 0); if (orderDir?.toUpperCase() === "DESC") result.reverse(); }
      if (limitRaw) result = result.slice(0, Number(limitRaw));
      const selected = selectPart.trim() === "*" ? Object.keys(tables[tableName.toLowerCase()][0]) : selectPart.split(",").map((s) => s.trim());
      if (selected.some((col) => !(col in tables[tableName.toLowerCase()][0]))) throw new Error("Une colonne SELECT n'existe pas.");
      setColumns(selected); setRows(result.map((row) => Object.fromEntries(selected.map((col) => [col, row[col]])))); setMessage(`${result.length} ligne(s) retournée(s) depuis ${tableName}.`);
    } catch (error) { setRows([]); setColumns([]); setMessage(error instanceof Error ? error.message : "Erreur SQL"); }
  };
  return <div className="space-y-3">
    <div className={panelClass}><div className="mb-2 flex items-center justify-between"><span className={labelClass}>SQL Editor</span><span className="text-[10px] text-[var(--ml-muted)]">Tables : students · courses</span></div><textarea data-hand-target="" className={inputClass + " min-h-[116px] resize-y font-mono text-xs"} value={query} onChange={(e) => setQuery(e.target.value)} /><div className="mt-2 flex flex-wrap gap-2"><button data-hand-target="" className={primaryClass} onClick={run}><Play size={13} /> Run query</button><button data-hand-target="" className={buttonClass} onClick={() => setQuery(initial)}>Exemple</button><button data-hand-target="" className={buttonClass} onClick={() => setQuery("SELECT * FROM courses;")}>Courses</button></div></div>
    <div className={panelClass}><div className="mb-2 text-xs text-[var(--ml-muted)]">{message}</div>{rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-[var(--ml-bg)]"><tr>{columns.map((col)=><th className="p-2" key={col}>{col}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i} className="border-t border-[var(--ml-border)]">{columns.map((col)=><td className="p-2" key={col}>{row[col]}</td>)}</tr>)}</tbody></table></div>}</div>
  </div>;
};

const MatrixTool: React.FC = () => {
  const [left, setLeft] = useState("1 2\n3 4"); const [right, setRight] = useState("5 6\n7 8"); const [operation, setOperation] = useState("add"); const [result, setResult] = useState<string[]>([]); const [error, setError] = useState("");
  const parse = (raw: string) => raw.trim().split(/\n+/).map((line) => line.trim().split(/[\s,;]+/).map(Number));
  const determinant = (m: number[][]): number => m.length === 1 ? m[0][0] : m[0].reduce((sum, value, col) => sum + (col % 2 ? -1 : 1) * value * determinant(m.slice(1).map((row) => row.filter((_, j) => j !== col))), 0);
  const calculate = () => {
    try {
      const A = parse(left), B = parse(right); if (A.some((r) => r.some((v) => !Number.isFinite(v))) || B.some((r) => r.some((v) => !Number.isFinite(v)))) throw new Error("Valeur numérique invalide.");
      if (A.some((r) => r.length !== A[0].length) || B.some((r) => r.length !== B[0].length)) throw new Error("Chaque ligne doit avoir le même nombre de colonnes.");
      let R: number[][];
      if (operation === "transpose") R = A[0].map((_, j) => A.map((row) => row[j]));
      else if (operation === "determinant") { if (A.length !== A[0].length || A.length > 5) throw new Error("Le déterminant nécessite une matrice carrée de taille ≤ 5."); setResult([[`det(A) = ${determinant(A)}`][0]]); setError(""); return; }
      else if (operation === "multiply") { if (A[0].length !== B.length) throw new Error("Colonnes de A ≠ lignes de B."); R = A.map((row) => B[0].map((_, j) => row.reduce((sum, v, k) => sum + v * B[k][j], 0))); }
      else { if (A.length !== B.length || A[0].length !== B[0].length) throw new Error("Les matrices doivent avoir la même dimension."); R = A.map((row,i) => row.map((v,j) => operation === "add" ? v + B[i][j] : v - B[i][j])); }
      setResult(R.map((row) => row.map((v) => Number(v.toFixed(4))).join("   "))); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Erreur"); setResult([]); }
  };
  return <div className="space-y-3"><div className="grid grid-cols-2 gap-2"><label><span className={labelClass}>Matrice A</span><textarea data-hand-target="" className={inputClass + " min-h-[100px] font-mono"} value={left} onChange={(e)=>setLeft(e.target.value)} /></label><label><span className={labelClass}>Matrice B</span><textarea data-hand-target="" className={inputClass + " min-h-[100px] font-mono"} value={right} onChange={(e)=>setRight(e.target.value)} /></label></div><div className="flex flex-wrap gap-1.5">{[{v:"add",t:"A + B"},{v:"subtract",t:"A − B"},{v:"multiply",t:"A × B"},{v:"transpose",t:"Aᵀ"},{v:"determinant",t:"det(A)"}].map((x)=><button key={x.v} data-hand-target="" className={operation===x.v?primaryClass:buttonClass} onClick={()=>setOperation(x.v)}>{x.t}</button>)}</div><button data-hand-target="" className={primaryClass+" w-full"} onClick={calculate}>Calculer</button>{error&&<p className="text-xs text-rose-500">{error}</p>}{result.length>0&&<div className={panelClass}><div className={labelClass}>Résultat</div><pre className="overflow-x-auto font-mono text-sm leading-7 text-[var(--ml-text)]">{result.join("\n")}</pre></div>}</div>;
};

const SortingTool: React.FC = () => {
  const [values, setValues] = useState<number[]>([42,18,67,25,91,36,54,12]); const [algorithm, setAlgorithm] = useState("bubble"); const [steps, setSteps] = useState<number[][]>([]); const [step, setStep] = useState(0);
  const generate = () => { const next = Array.from({length:10},()=>Math.floor(Math.random()*90)+10); setValues(next); setSteps([]); setStep(0); };
  const buildSteps = () => {
    const a=[...values], states:number[][]=[[...values]]; const save=()=>states.push([...a]);
    if (algorithm === "bubble") { for(let i=0;i<a.length;i++) for(let j=0;j<a.length-i-1;j++) if(a[j]>a[j+1]){[a[j],a[j+1]]=[a[j+1],a[j]];save();} }
    else if (algorithm === "selection") { for(let i=0;i<a.length;i++){let m=i;for(let j=i+1;j<a.length;j++)if(a[j]<a[m])m=j;if(m!==i){[a[i],a[m]]=[a[m],a[i]];save();}} }
    else if (algorithm === "insertion") { for(let i=1;i<a.length;i++){const v=a[i];let j=i-1;while(j>=0&&a[j]>v){a[j+1]=a[j];j--;save();}a[j+1]=v;save();} }
    else if (algorithm === "merge") { const mergeSort=(lo:number,hi:number):void=>{if(hi-lo<=1)return;const mid=Math.floor((lo+hi)/2);mergeSort(lo,mid);mergeSort(mid,hi);const left=a.slice(lo,mid),right=a.slice(mid,hi);let i=0,j=0,k=lo;while(i<left.length&&j<right.length){a[k++]=left[i]<=right[j]?left[i++]:right[j++];save();}while(i<left.length){a[k++]=left[i++];save();}while(j<right.length){a[k++]=right[j++];save();}};mergeSort(0,a.length); }
    else { const quick=(lo:number,hi:number):void=>{if(lo>=hi)return;const pivot=a[hi];let i=lo;for(let j=lo;j<hi;j++)if(a[j]<pivot){[a[i],a[j]]=[a[j],a[i]];i++;save();}[a[i],a[hi]]=[a[hi],a[i]];save();quick(lo,i-1);quick(i+1,hi);};quick(0,a.length-1); }
    setSteps(states);setStep(0);
  };
  const current=steps[step]??values; const max=Math.max(...values,1);
  return <div className="space-y-3"><div className="flex flex-wrap items-center gap-2"><select data-hand-target="" className={inputClass+" max-w-[190px]"} value={algorithm} onChange={(e)=>{setAlgorithm(e.target.value);setSteps([]);}}>{[["bubble","Bubble sort"],["selection","Selection sort"],["insertion","Insertion sort"],["merge","Merge sort"],["quick","Quick sort"]].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select><button data-hand-target="" className={buttonClass} onClick={generate}>Nouvelle liste</button><button data-hand-target="" className={primaryClass} onClick={buildSteps}>Générer les étapes</button></div><div className="flex h-48 items-end gap-1 rounded-2xl bg-[var(--ml-bg)] p-3">{current.map((v,i)=><div key={i} className="flex flex-1 flex-col items-center justify-end gap-1"><span className="text-[9px] text-[var(--ml-muted)]">{v}</span><div className="w-full rounded-t-md bg-[var(--ml-primary)]" style={{height:`${Math.max(8,(v/max)*130)}px`}} /></div>)}</div><div className="flex items-center justify-between gap-2"><span className="text-xs text-[var(--ml-muted)]">{steps.length?`Étape ${step+1} / ${steps.length}`:"Générez les étapes pour démarrer."}</span><div className="flex gap-1.5"><button data-hand-target="" className={buttonClass} disabled={!steps.length||step===0} onClick={()=>setStep((s)=>s-1)}>Précédent</button><button data-hand-target="" className={primaryClass} disabled={!steps.length||step>=steps.length-1} onClick={()=>setStep((s)=>s+1)}>Suivant</button></div></div></div>;
};

const PathfindingTool: React.FC = () => {
  const rows=9, cols=13; const [walls,setWalls]=useState<Set<number>>(()=>new Set([28,29,30,43,56,69,82])); const [start,setStart]=useState(26); const [goal,setGoal]=useState(90); const [edit,setEdit]=useState("wall"); const [algorithm,setAlgorithm]=useState("astar"); const [visited,setVisited]=useState<number[]>([]); const [path,setPath]=useState<number[]>([]); const [step,setStep]=useState(0);
  const search=()=>{
    const key=(r:number,c:number)=>r*cols+c; const heuristic=(a:number,b:number)=>Math.abs(Math.floor(a/cols)-Math.floor(b/cols))+Math.abs(a%cols-b%cols);
    const open=[start], came=new Map<number,number>(), cost=new Map<number,number>([[start,0]]), seen:number[]=[]; const closed=new Set<number>();
    while(open.length){ if(algorithm==="astar"||algorithm==="dijkstra") open.sort((a,b)=>((cost.get(a)??Infinity)+(algorithm==="astar"?heuristic(a,goal):0))-((cost.get(b)??Infinity)+(algorithm==="astar"?heuristic(b,goal):0))); const current=algorithm==="dfs"?open.pop()!:open.shift()!; if(closed.has(current))continue;closed.add(current);seen.push(current);if(current===goal)break; const r=Math.floor(current/cols),c=current%cols; const neighbors=[[r-1,c],[r+1,c],[r,c-1],[r,c+1]].filter(([nr,nc])=>nr>=0&&nr<rows&&nc>=0&&nc<cols).map(([nr,nc])=>key(nr,nc)).filter(n=>!walls.has(n)&&!closed.has(n)); if(algorithm==="dfs")neighbors.reverse(); for(const n of neighbors){const next=(cost.get(current)??0)+1;if(next<(cost.get(n)??Infinity)){cost.set(n,next);came.set(n,current);if(!open.includes(n))open.push(n);}} }
    const route:number[]=[];if(closed.has(goal)){let cur=goal;route.push(cur);while(cur!==start&&came.has(cur)){cur=came.get(cur)!;route.push(cur);}route.reverse();}setVisited(seen);setPath(route);setStep(0);
  };
  const clear=()=>{setWalls(new Set());setVisited([]);setPath([]);setStep(0);};
  const visibleVisited=new Set(visited.slice(0,step+1)); const visiblePath=new Set(path.slice(0,Math.max(0,step+1)));
  return <div className="space-y-3"><div className="flex flex-wrap gap-2"><select data-hand-target="" className={inputClass+" max-w-[160px]"} value={algorithm} onChange={(e)=>setAlgorithm(e.target.value)}><option value="bfs">BFS</option><option value="dfs">DFS</option><option value="dijkstra">Dijkstra</option><option value="astar">A*</option></select><select data-hand-target="" className={inputClass+" max-w-[150px]"} value={edit} onChange={(e)=>setEdit(e.target.value)}><option value="wall">Ajouter mur</option><option value="erase">Effacer</option><option value="start">Départ</option><option value="goal">Arrivée</option></select><button data-hand-target="" className={primaryClass} onClick={search}>Find path</button><button data-hand-target="" className={buttonClass} onClick={clear}>Clear walls</button></div><div className="mx-auto grid max-w-[560px] gap-1" style={{gridTemplateColumns:`repeat(${cols},minmax(0,1fr))`}}>{Array.from({length:rows*cols},(_,i)=>{const isStart=i===start,isGoal=i===goal,isWall=walls.has(i),isPath=visiblePath.has(i),isVisited=visibleVisited.has(i);return <button key={i} data-hand-target="" aria-label={`Cellule ${i}`} onClick={()=>{setVisited([]);setPath([]);if(edit==="start")setStart(i);else if(edit==="goal")setGoal(i);else setWalls((old)=>{const n=new Set(old);if(edit==="wall")n.add(i);else n.delete(i);return n;});}} className={`aspect-square rounded-[4px] border text-[8px] ${isStart?"border-emerald-700 bg-emerald-500":isGoal?"border-rose-700 bg-rose-500":isWall?"border-slate-700 bg-slate-700":isPath?"border-amber-400 bg-amber-300":isVisited?"border-sky-300 bg-sky-200":"border-[var(--ml-border)] bg-[var(--ml-surface)]"}`}>{isStart?"S":isGoal?"G":""}</button>;})}</div><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-[var(--ml-muted)]">Explorés : {visited.length} · Longueur du chemin : {path.length?path.length-1:"—"}</span><div className="flex gap-1.5"><button data-hand-target="" className={buttonClass} disabled={!visited.length||step===0} onClick={()=>setStep((s)=>Math.max(0,s-1))}>−</button><button data-hand-target="" className={buttonClass} disabled={!visited.length||step>=visited.length-1} onClick={()=>setStep((s)=>Math.min(visited.length-1,s+1))}>Étape +</button><button data-hand-target="" className={buttonClass} onClick={()=>setStep(Math.max(0,visited.length-1))}>Tout afficher</button></div></div></div>;
};

const DatasetTool: React.FC = () => {
  const [rows,setRows]=useState<Array<Record<string,unknown>>>([
    {Name:"A",Score:12,Hours:3,Group:"A"},{Name:"B",Score:16,Hours:5,Group:"B"},
    {Name:"C",Score:9,Hours:2,Group:"A"},{Name:"D",Score:18,Hours:7,Group:"B"},
    {Name:"E",Score:14,Hours:4,Group:"A"},
  ]);
  const [column,setColumn]=useState("Score"); const [secondColumn,setSecondColumn]=useState("Hours");
  const [categoryColumn,setCategoryColumn]=useState("Group"); const [plot,setPlot]=useState("histogram");
  const [fileName,setFileName]=useState("sample_dataset.csv");
  const headers=Object.keys(rows[0]??{});
  const isNumeric=(value:unknown)=>typeof value==="number"||(typeof value==="string"&&String(value).trim()!==""&&Number.isFinite(Number(value)));
  const numeric=useMemo(()=>headers.filter(k=>rows.some(r=>isNumeric(r[k]))),[rows]);
  const categorical=headers.filter(k=>!numeric.includes(k));
  const values=rows.map(r=>Number(r[column])).filter(Number.isFinite);
  const sorted=[...values].sort((a,b)=>a-b);
  const quantile=(q:number)=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*q))]:0;
  const mean=values.length?values.reduce((a,b)=>a+b,0)/values.length:0;
  const median=sorted.length?sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2:0;
  const variance=values.length?values.reduce((sum,v)=>sum+(v-mean)**2,0)/values.length:0;
  const mode=(()=>{const counts=new Map<number,number>();values.forEach(v=>counts.set(v,(counts.get(v)??0)+1));return [...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]??"—";})();
  const upload=async(file?:File)=>{if(!file)return;try{const data=await file.arrayBuffer();const workbook=XLSX.read(data,{type:"array"});const sheet=workbook.Sheets[workbook.SheetNames[0]];const parsed=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:""});if(parsed.length){const keys=Object.keys(parsed[0]);setRows(parsed);setColumn(keys.find(k=>parsed.some(r=>isNumeric(r[k])))??keys[0]);setSecondColumn(keys.find(k=>k!==column&&parsed.some(r=>isNumeric(r[k])))??keys[0]);setCategoryColumn(keys.find(k=>!parsed.some(r=>isNumeric(r[k])))??keys[0]);setFileName(file.name);}}catch{setFileName(`${file.name} · erreur de lecture`);}};
  const chart=(()=>{
    const W=560,H=190,pad=24,innerW=W-pad*2,innerH=H-pad*2;
    const line=(points:Array<[number,number]>,color="var(--ml-primary)")=><polyline points={points.map(([x,y])=>`${pad+x*innerW},${H-pad-y*innerH}`).join(" ")} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>;
    const dots=(points:Array<[number,number]>)=>points.map(([x,y],i)=><circle key={i} cx={pad+x*innerW} cy={H-pad-y*innerH} r="3.5" fill="var(--ml-primary)"/>);
    const axis=<g stroke="var(--ml-border)" strokeWidth="1"><line x1={pad} y1={H-pad} x2={W-pad} y2={H-pad}/><line x1={pad} y1={pad} x2={pad} y2={H-pad}/></g>;
    if(plot==="histogram"){
      const min=Math.min(...values,0),max=Math.max(...values,1),bins=Array.from({length:10},(_,i)=>values.filter(v=>Math.min(9,Math.floor((v-min)/(max-min||1)*10))===i).length),peak=Math.max(...bins,1);
      return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{bins.map((n,i)=><rect key={i} x={pad+i*innerW/10+2} y={H-pad-(n/peak)*innerH} width={innerW/10-4} height={(n/peak)*innerH} rx="3" fill="var(--ml-primary)" opacity=".82"/>)}<text x={pad} y={H-5} fontSize="9" fill="var(--ml-muted)">{min}</text><text x={W-pad} y={H-5} textAnchor="end" fontSize="9" fill="var(--ml-muted)">{max}</text></svg>;
    }
    if(plot==="box"){
      const min=sorted[0]??0,max=sorted.at(-1)??1,q1=quantile(.25),q2=median,q3=quantile(.75),scale=(v:number)=>pad+((v-min)/(max-min||1))*innerW;
      return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}<line x1={scale(min)} y1={H/2} x2={scale(max)} y2={H/2} stroke="var(--ml-muted)" strokeWidth="2"/><line x1={scale(min)} y1={H/2-12} x2={scale(min)} y2={H/2+12} stroke="var(--ml-muted)"/><line x1={scale(max)} y1={H/2-12} x2={scale(max)} y2={H/2+12} stroke="var(--ml-muted)"/><rect x={scale(q1)} y={H/2-25} width={Math.max(2,scale(q3)-scale(q1))} height="50" rx="5" fill="var(--ml-primary)" opacity=".2" stroke="var(--ml-primary)"/><line x1={scale(q2)} y1={H/2-25} x2={scale(q2)} y2={H/2+25} stroke="var(--ml-primary)" strokeWidth="3"/><g fill="var(--ml-muted)" fontSize="10"><text x={scale(min)} y={H/2+43} textAnchor="middle">min {min}</text><text x={scale(q1)} y={H/2-34} textAnchor="middle">Q1 {q1}</text><text x={scale(q2)} y={H/2+43} textAnchor="middle">Med {q2}</text><text x={scale(q3)} y={H/2-34} textAnchor="middle">Q3 {q3}</text><text x={scale(max)} y={H/2+43} textAnchor="middle">max {max}</text></g></svg>;
    }
    if(plot==="scatter"){
      const pairs=rows.map(r=>[Number(r[secondColumn]),Number(r[column])] as [number,number]).filter(p=>p.every(Number.isFinite));const xs=pairs.map(p=>p[0]),ys=pairs.map(p=>p[1]);const xmin=Math.min(...xs,0),xmax=Math.max(...xs,1),ymin=Math.min(...ys,0),ymax=Math.max(...ys,1);const points=pairs.map(([x,y])=>[(x-xmin)/(xmax-xmin||1),(y-ymin)/(ymax-ymin||1)] as [number,number]);return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{dots(points)}<text x={W/2} y={H-5} textAnchor="middle" fontSize="9" fill="var(--ml-muted)">{secondColumn} →</text><text x="5" y="12" fontSize="9" fill="var(--ml-muted)">{column} ↑</text></svg>;
    }
    if(plot==="ecdf"){
      const points=sorted.map((_,i)=>[i/Math.max(1,sorted.length-1),(i+1)/sorted.length] as [number,number]);return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{line(points)}{dots(points)}<text x={W/2} y={H-5} textAnchor="middle" fontSize="9" fill="var(--ml-muted)">Valeurs triées</text></svg>;
    }
    if(plot==="qq"){
      const sd=Math.sqrt(variance)||1;const raw=sorted.map((v,i)=>[inverseNormalCdf((i+.5)/Math.max(1,sorted.length)),(v-mean)/sd] as [number,number]);const xs=raw.map(p=>p[0]),ys=raw.map(p=>p[1]);const xmin=Math.min(...xs,-1),xmax=Math.max(...xs,1),ymin=Math.min(...ys,-1),ymax=Math.max(...ys,1);const points=raw.map(([x,y])=>[(x-xmin)/(xmax-xmin||1),(y-ymin)/(ymax-ymin||1)] as [number,number]);return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}<line x1={pad} y1={H-pad} x2={W-pad} y2={pad} stroke="var(--ml-muted)" strokeDasharray="5 4"/>{dots(points)}<text x={W/2} y={H-5} textAnchor="middle" fontSize="9" fill="var(--ml-muted)">Quantiles théoriques normaux →</text></svg>;
    }
    if(plot==="correlation"){
      const cols=numeric.slice(0,6);const corr=(a:string,b:string)=>{const pairs=rows.map(r=>[Number(r[a]),Number(r[b])]).filter(p=>p.every(Number.isFinite));if(pairs.length<2)return 0;const mx=pairs.reduce((s,p)=>s+p[0],0)/pairs.length,my=pairs.reduce((s,p)=>s+p[1],0)/pairs.length;const cov=pairs.reduce((s,p)=>s+(p[0]-mx)*(p[1]-my),0),sx=Math.sqrt(pairs.reduce((s,p)=>s+(p[0]-mx)**2,0)),sy=Math.sqrt(pairs.reduce((s,p)=>s+(p[1]-my)**2,0));return sx*sy?cov/(sx*sy):0;};const cell=Math.min(62,innerW/Math.max(1,cols.length));return <svg viewBox={`0 0 ${Math.max(W,pad*2+cell*cols.length)} ${Math.max(H,pad*2+cell*cols.length)}`} className="w-full">{cols.map((a,i)=>cols.map((b,j)=>{const c=corr(a,b),opacity=Math.abs(c);return <g key={`${a}-${b}`}><rect x={pad+j*cell} y={pad+i*cell} width={cell-2} height={cell-2} rx="4" fill={c>=0?"#0d9488":"#e87979"} opacity={.12+opacity*.75}/><text x={pad+j*cell+cell/2} y={pad+i*cell+cell/2+3} textAnchor="middle" fontSize="9" fill="#10202b">{c.toFixed(2)}</text></g>;}))}</svg>;
    }
    if(plot==="count"){
      const counts=new Map<string,number>();rows.forEach(r=>{const k=String(r[categoryColumn]??"");counts.set(k,(counts.get(k)??0)+1);});const entries=[...counts.entries()].slice(0,10),peak=Math.max(...entries.map(e=>e[1]),1);return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{entries.map(([name,count],i)=><g key={name}><rect x={pad+i*innerW/Math.max(1,entries.length)+3} y={H-pad-count/peak*innerH} width={innerW/Math.max(1,entries.length)-6} height={count/peak*innerH} rx="3" fill="var(--ml-primary)"/><text x={pad+i*innerW/Math.max(1,entries.length)+innerW/Math.max(1,entries.length)/2} y={H-pad+13} textAnchor="middle" fontSize="9" fill="var(--ml-muted)">{name.slice(0,7)}</text></g>)}</svg>;
    }
    const max=Math.max(...values,1),min=Math.min(...values,0);const points=values.slice(0,50).map((v,i)=>[i/Math.max(1,Math.min(values.length,50)-1),(v-min)/(max-min||1)] as [number,number]);
    if(plot==="bar")return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{values.slice(0,24).map((v,i)=><rect key={i} x={pad+i*innerW/Math.max(1,Math.min(values.length,24))+2} y={H-pad-((v-min)/(max-min||1))*innerH} width={innerW/Math.max(1,Math.min(values.length,24))-4} height={((v-min)/(max-min||1))*innerH} rx="2" fill="var(--ml-primary)"/> )}</svg>;
    return <svg viewBox={`0 0 ${W} ${H}`} className="w-full">{axis}{line(points)}{dots(points)}</svg>;
  })();
  return <div className="space-y-3">
    <div className={panelClass}><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-sm font-bold text-[var(--ml-text)]">{fileName}</div><div className="text-[10px] text-[var(--ml-muted)]">{rows.length} lignes · {headers.length} colonnes</div></div><label data-hand-target="" className={buttonClass+" cursor-pointer"}><Download size={13}/> Import CSV / Excel<input data-hand-target="" type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e)=>void upload(e.target.files?.[0])}/></label></div><div className="mt-3 grid gap-2 sm:grid-cols-3"><label><span className={labelClass}>Variable numérique</span><select data-hand-target="" className={inputClass} value={column} onChange={(e)=>setColumn(e.target.value)}>{numeric.map(k=><option key={k}>{k}</option>)}</select></label><label><span className={labelClass}>X / deuxième variable</span><select data-hand-target="" className={inputClass} value={secondColumn} onChange={(e)=>setSecondColumn(e.target.value)}>{numeric.map(k=><option key={k}>{k}</option>)}</select></label><label><span className={labelClass}>Catégorie</span><select data-hand-target="" className={inputClass} value={categoryColumn} onChange={(e)=>setCategoryColumn(e.target.value)}>{(categorical.length?categorical:headers).map(k=><option key={k}>{k}</option>)}</select></label></div></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[{k:"Moyenne",v:mean.toFixed(2)},{k:"Médiane",v:median.toFixed(2)},{k:"Mode",v:String(mode)},{k:"Min / Max",v:`${sorted[0]??"—"} / ${sorted.at(-1)??"—"} `},{k:"Écart-type",v:Math.sqrt(variance).toFixed(2)},{k:"Variance",v:variance.toFixed(2)},{k:"Q1",v:quantile(.25)},{k:"Q3",v:quantile(.75)}].map(x=><div key={x.k} className={panelClass}><div className="text-[10px] text-[var(--ml-muted)]">{x.k}</div><div className="mt-1 text-lg font-bold text-[var(--ml-text)]">{x.v}</div></div>)}</div>
    <div className={panelClass}><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className={labelClass+" !mb-0"}>Visualisation</div><select data-hand-target="" className={inputClass+" max-w-[220px]"} value={plot} onChange={(e)=>setPlot(e.target.value)}><option value="histogram">Histogramme</option><option value="box">Box plot</option><option value="scatter">Scatter plot</option><option value="line">Line plot</option><option value="bar">Bar plot</option><option value="count">Count plot</option><option value="qq">Q-Q plot</option><option value="correlation">Correlation heatmap</option><option value="ecdf">ECDF</option></select></div><div className="overflow-x-auto">{chart}</div><div className="text-[10px] text-[var(--ml-muted)]">{plot==="scatter"?`${secondColumn} (X) · ${column} (Y)`:plot==="correlation"?"Corrélation de Pearson entre les variables numériques":"Variable : "+column}</div></div>
    <div className={panelClass+" overflow-x-auto"}><div className={labelClass}>Aperçu des données</div><table className="w-full text-left text-xs"><thead><tr>{headers.map(k=><th className="p-2" key={k}>{k}</th>)}</tr></thead><tbody>{rows.slice(0,8).map((r,i)=><tr key={i} className="border-t border-[var(--ml-border)]">{headers.map(k=><td className="p-2" key={k}>{String(r[k])}</td>)}</tr>)}</tbody></table></div>
  </div>;
};

const ImageTool: React.FC = () => {
  const [src,setSrc]=useState<string | null>(null); const [filter,setFilter]=useState("original"); const [imageLoaded,setImageLoaded]=useState(false); const canvasRef=useRef<HTMLCanvasElement|null>(null); const imageRef=useRef<HTMLImageElement|null>(null);
  useEffect(()=>()=>{if(src)URL.revokeObjectURL(src);},[src]);
  useEffect(()=>{const canvas=canvasRef.current,img=imageRef.current;if(!canvas||!img||!img.complete||!img.naturalWidth)return;const maxW=640,maxH=360,scale=Math.min(1,maxW/img.naturalWidth,maxH/img.naturalHeight);canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext("2d");if(!ctx)return;ctx.drawImage(img,0,0,canvas.width,canvas.height);if(filter==="original")return;const image=ctx.getImageData(0,0,canvas.width,canvas.height),d=image.data,w=canvas.width,h=canvas.height;const gray=new Uint8ClampedArray(w*h);for(let i=0;i<d.length;i+=4){const g=.299*d[i]+.587*d[i+1]+.114*d[i+2];gray[i/4]=g;if(filter==="grayscale")d[i]=d[i+1]=d[i+2]=g;else if(filter==="invert"){d[i]=255-d[i];d[i+1]=255-d[i+1];d[i+2]=255-d[i+2];}else if(filter==="threshold"){const t=g>128?255:0;d[i]=d[i+1]=d[i+2]=t;}else if(filter==="sepia"){const r=d[i],gg=d[i+1],b=d[i+2];d[i]=Math.min(255,.393*r+.769*gg+.189*b);d[i+1]=Math.min(255,.349*r+.686*gg+.168*b);d[i+2]=Math.min(255,.272*r+.534*gg+.131*b);}}
    if(filter==="edges"){const copy=new Uint8ClampedArray(d);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const at=(y*w+x)*4;const gx=-gray[(y-1)*w+x-1]+gray[(y-1)*w+x+1]-2*gray[y*w+x-1]+2*gray[y*w+x+1]-gray[(y+1)*w+x-1]+gray[(y+1)*w+x+1];const gy=-gray[(y-1)*w+x-1]-2*gray[(y-1)*w+x]-gray[(y-1)*w+x+1]+gray[(y+1)*w+x-1]+2*gray[(y+1)*w+x]+gray[(y+1)*w+x+1];const edge=Math.min(255,Math.hypot(gx,gy));copy[at]=copy[at+1]=copy[at+2]=edge;copy[at+3]=255;}image.data.set(copy);}
    ctx.putImageData(image,0,0);},[src,filter,imageLoaded]);
  return <div className="space-y-3"><div className={panelClass}><label data-hand-target="" className={buttonClass+" cursor-pointer"}><ImageIcon size={14}/> Importer une image<input data-hand-target="" className="hidden" type="file" accept="image/*" onChange={(e)=>{const f=e.target.files?.[0];if(f){setImageLoaded(false);setSrc(URL.createObjectURL(f));setFilter("original");}}}/></label><div className="mt-3 flex flex-wrap gap-1.5">{[["original","Original"],["grayscale","Niveaux de gris"],["threshold","Seuillage"],["invert","Inversion"],["sepia","Sépia"],["edges","Contours · Sobel"]].map(([v,t])=><button key={v} data-hand-target="" className={filter===v?primaryClass:buttonClass} onClick={()=>setFilter(v)}>{t}</button>)}</div></div>{src?<div className={panelClass+" flex justify-center overflow-hidden"}><img ref={imageRef} src={src} alt="Source" className="hidden" onLoad={()=>setImageLoaded(true)}/><canvas ref={canvasRef} className="max-h-[360px] max-w-full rounded-xl" /></div>:<div className={panelClass+" flex min-h-[180px] items-center justify-center text-xs text-[var(--ml-muted)]"}>Importez une image pour commencer.</div>}</div>;
};

export const LessonToolContent: React.FC<{ block: LessonToolBlock }> = ({ block }) => {
  switch(block.toolId){case "calculator":return <CalculatorTool/>;case "equation":return <EquationTool/>;case "logic":return <LogicTool/>;case "sql":return <SqlTool/>;case "matrix":return <MatrixTool/>;case "sorting":return <SortingTool/>;case "pathfinding":return <PathfindingTool/>;case "dataset":return <DatasetTool/>;case "image":return <ImageTool/>;}
};

export const LessonStudioPanel: React.FC<{ onClose: () => void; onToast?: (message: string) => void; onAddToCanvas?: (lesson: LessonTemplate) => void }> = ({ onClose, onToast, onAddToCanvas }) => {
  const [templates,setTemplates]=useState<LessonTemplate[]>([]); const [loaded,setLoaded]=useState(false); const [view,setView]=useState<"library"|"builder"|"run">("library"); const [draft,setDraft]=useState<LessonTemplate|null>(null); const [activeBlockId,setActiveBlockId]=useState<string|null>(null); const [activeRunIndex,setActiveRunIndex]=useState(0); const [search,setSearch]=useState("");
  // Pinch-and-drag scrolling is scoped to Lesson Studio scroll regions only.
  // Remote: the configured Next key/button scrolls down; Previous scrolls up.
  useEffect(() => {
    let wasPinching = false;
    let lastY = 0;
    let lastScrollAt = 0;
    const findScrollArea = (x: number, y: number): HTMLElement | null => {
      const hit = document.elementFromPoint(x, y);
      if (hit?.closest("[data-hand-target]")) return null;
      const area = hit?.closest("[data-lesson-scroll]") as HTMLElement | null;
      return area && area.scrollHeight > area.clientHeight + 2 ? area : null;
    };
    const unsubscribeSnapshot = visionBridge.subscribe((snapshot) => {
      const pointer = snapshot.pointer;
      const pinching = snapshot.mode === "HAND_ML" && pointer.detected && pointer.pinching;
      if (pinching) {
        const area = findScrollArea(pointer.clientX, pointer.clientY);
        if (area && wasPinching) {
          const deltaY = pointer.clientY - lastY;
          if (Math.abs(deltaY) > 1.5) area.scrollTop -= deltaY * 1.35;
        }
        lastY = pointer.clientY;
      }
      wasPinching = pinching;
    });
    const unsubscribeRemote = visionBridge.onRemoteAction((event, snapshot) => {
      if (snapshot.mode !== "REMOTE" || !snapshot.pointer.detected) return;
      const area = findScrollArea(snapshot.pointer.clientX, snapshot.pointer.clientY);
      if (!area) return;
      const now = performance.now();
      if (now - lastScrollAt < 120) return;
      lastScrollAt = now;
      area.scrollBy({ top: event === "LEFT_CLICK" ? 300 : -300, behavior: "auto" });
    });
    return () => { unsubscribeSnapshot(); unsubscribeRemote(); };
  }, []);
  useEffect(()=>{let alive=true;void Promise.all([idbGetKV<LessonTemplate[]>(STORAGE_KEY),idbGetKV<LessonTemplate>(WORKING_DRAFT_KEY)]).then(([stored,working])=>{if(!alive)return;setTemplates(Array.isArray(stored)?stored:[]);if(working){setDraft(working);setView("builder");}setLoaded(true);}).catch(()=>{if(alive)setLoaded(true);});return()=>{alive=false;};},[]);
  useEffect(()=>{if(!loaded)return;void idbSetKV(WORKING_DRAFT_KEY,draft).catch(()=>{});},[draft,loaded]);
  const persist=async(next:LessonTemplate[])=>{setTemplates(next);try{await idbSetKV(STORAGE_KEY,next);onToast?.("Leçons enregistrées");}catch{onToast?.("Impossible d'enregistrer dans le stockage local");}};
  const filtered=templates.filter((t)=>`${t.title} ${t.subject}`.toLowerCase().includes(search.toLowerCase()));
  const activeBlock=draft?.blocks.find((b)=>b.id===activeBlockId)??null;
  const startNew=()=>{setDraft(defaultLesson());setActiveBlockId(null);setView("builder");};
  const saveDraft=async()=>{if(!draft)return;const clean={...draft,title:draft.title.trim()||"Leçon sans titre",updatedAt:Date.now()};const exists=templates.some((t)=>t.id===clean.id);await persist(exists?templates.map((t)=>t.id===clean.id?clean:t):[clean,...templates]);setDraft(null);setActiveBlockId(null);setView("library");};
  const duplicate=(lesson:LessonTemplate)=>{const copy:LessonTemplate={...lesson,id:uid(),title:`${lesson.title} (copie)`,blocks:lesson.blocks.map((b)=>({...b,id:uid()})),createdAt:Date.now(),updatedAt:Date.now()};void persist([copy,...templates]);};
  const addTool=(toolId:ToolId)=>{if(!draft)return;const block=newBlock(toolId);setDraft({...draft,blocks:[...draft.blocks,block],updatedAt:Date.now()});setActiveBlockId(block.id);};
  const updateBlock=(id:string,patch:Partial<LessonToolBlock>)=>setDraft((current)=>current?({...current,blocks:current.blocks.map((b)=>b.id===id?{...b,...patch}:b),updatedAt:Date.now()}):current);
  const removeBlock=(id:string)=>{if(!draft)return;setDraft({...draft,blocks:draft.blocks.filter((b)=>b.id!==id)});if(activeBlockId===id)setActiveBlockId(null);};
  const openLesson=(lesson:LessonTemplate)=>{setDraft({...lesson,blocks:lesson.blocks.map((b)=>({...b}))});setView("builder");setActiveBlockId(null);};
  const runLesson=()=>{if(!draft||!draft.blocks.length)return;setActiveRunIndex(0);setView("run");};
  const currentRunBlock=draft?.blocks[activeRunIndex]??null;
  const addDraftToCanvas=async()=>{if(!draft||!draft.blocks.length)return;const clean={...draft,title:draft.title.trim()||"Leçon sans titre",updatedAt:Date.now(),blocks:draft.blocks.map((b)=>({...b}))};const exists=templates.some((t)=>t.id===clean.id);await persist(exists?templates.map((t)=>t.id===clean.id?clean:t):[clean,...templates]);onAddToCanvas?.(clean);};
  const moveBlock=(id:string,delta:number)=>{if(!draft)return;const index=draft.blocks.findIndex((b)=>b.id===id),next=index+delta;if(next<0||next>=draft.blocks.length)return;const blocks=[...draft.blocks];[blocks[index],blocks[next]]=[blocks[next],blocks[index]];setDraft({...draft,blocks});};
  return <div data-lesson-studio="" className="fixed right-4 top-[84px] z-[60] flex max-h-[calc(100vh-104px)] w-[min(960px,calc(100vw-32px))] flex-col overflow-hidden rounded-[26px] border border-[var(--ml-border)] bg-[var(--ml-surface)] shadow-2xl">
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--ml-border)] px-4 py-3"><div className="flex min-w-0 items-center gap-2"><div className="rounded-xl bg-[var(--ml-primary)]/10 p-2 text-[var(--ml-primary)]"><BookOpen size={18}/></div><div className="min-w-0"><div className="truncate text-sm font-bold text-[var(--ml-text)]">Lesson Builder</div><div className="text-[10px] text-[var(--ml-muted)]">Interactive teaching toolbox</div></div></div><div className="flex items-center gap-1"><button data-hand-target="" className={buttonClass+" !p-2"} title="Close" onClick={onClose}><X size={16}/></button></div></header>
    {!loaded?<div className="p-8 text-center text-sm text-[var(--ml-muted)]">Chargement des leçons…</div>:view==="library"?<div data-lesson-scroll="" className="min-h-0 flex-1 overflow-y-auto p-4"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><div className="text-base font-bold text-[var(--ml-text)]">Mes leçons</div><div className="text-xs text-[var(--ml-muted)]">Créez des séquences avec les outils interactifs du tableau.</div></div><button data-hand-target="" className={primaryClass} onClick={startNew}><Plus size={14}/> Nouvelle leçon</button></div><div className="relative mb-3"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ml-muted)]"/><input data-hand-target="" className={inputClass+" pl-9"} placeholder="Rechercher une leçon…" value={search} onChange={(e)=>setSearch(e.target.value)}/></div>{filtered.length===0?<div className={panelClass+" flex min-h-[180px] flex-col items-center justify-center text-center"}><BookOpen size={28} className="mb-2 text-[var(--ml-muted)]"/><div className="text-sm font-semibold text-[var(--ml-text)]">Aucune leçon enregistrée</div><div className="mt-1 text-xs text-[var(--ml-muted)]">Commencez par créer une leçon et ajouter des outils.</div></div>:<div className="grid gap-3 sm:grid-cols-2">{filtered.map((lesson)=><article key={lesson.id} className={panelClass+" flex flex-col gap-3"}><div><div className="text-sm font-bold text-[var(--ml-text)]">{lesson.title}</div><div className="mt-1 text-[11px] text-[var(--ml-muted)]">{lesson.subject} · {lesson.blocks.length} outil(s)</div></div><div className="flex flex-wrap gap-1">{lesson.blocks.slice(0,4).map((b)=><span key={b.id} className="rounded-full bg-[var(--ml-bg)] px-2 py-1 text-[10px] text-[var(--ml-muted)]">{TOOLS.find((t)=>t.id===b.toolId)?.title}</span>)}</div><div className="mt-auto flex flex-wrap gap-1.5"><button data-hand-target="" className={primaryClass+" flex-1"} onClick={()=>openLesson(lesson)}>Ouvrir / Modifier</button><button data-hand-target="" className={buttonClass+" !px-2"} title="Ajouter au tableau" onClick={()=>onAddToCanvas?.({...lesson,blocks:lesson.blocks.map((b)=>({...b}))})}><Plus size={14}/></button><button data-hand-target="" className={buttonClass+" !px-2"} title="Dupliquer" onClick={()=>duplicate(lesson)}><Copy size={14}/></button><button data-hand-target="" className={buttonClass+" !px-2"} title="Supprimer" onClick={()=>{if(window.confirm(`Supprimer « ${lesson.title} » ?`))void persist(templates.filter((t)=>t.id!==lesson.id));}}><Trash2 size={14}/></button></div></article>)}</div>}</div>:view==="builder"&&draft?<div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[250px_minmax(0,1fr)]"><aside data-lesson-scroll="" className="min-h-0 overflow-y-auto border-b border-[var(--ml-border)] p-3 md:border-b-0 md:border-r"><div className="mb-3 flex items-center justify-between"><button data-hand-target="" className={buttonClass+" !px-2"} onClick={()=>setView("library")}><ArrowLeft size={13}/> Bibliothèque</button><button data-hand-target="" className={primaryClass+" !px-2"} onClick={()=>void saveDraft()}><Save size={13}/> Save</button></div><label className={labelClass}>Titre de la leçon</label><input data-hand-target="" className={inputClass+" mb-2"} value={draft.title} onChange={(e)=>setDraft({...draft,title:e.target.value})}/><label className={labelClass}>Matière</label><input data-hand-target="" className={inputClass+" mb-4"} value={draft.subject} onChange={(e)=>setDraft({...draft,subject:e.target.value})}/><div className="mb-2 flex items-center justify-between"><span className={labelClass+" !mb-0"}>Outils de la leçon</span><span className="text-[10px] text-[var(--ml-muted)]">{draft.blocks.length}</span></div>{draft.blocks.map((block,index)=><div key={block.id} className={`mb-2 rounded-xl border p-2 ${activeBlockId===block.id?"border-[var(--ml-primary)] bg-[var(--ml-primary)]/5":"border-[var(--ml-border)]"}`}><button data-hand-target="" className="w-full text-left" onClick={()=>setActiveBlockId(block.id)}><div className="flex items-center gap-2 text-xs font-semibold text-[var(--ml-text)]"><span className="text-[var(--ml-primary)]">{index+1}.</span>{block.title}</div><div className="mt-1 text-[10px] text-[var(--ml-muted)]">{block.mode} · {block.difficulty}</div></button><div className="mt-2 flex gap-1"><button data-hand-target="" className={buttonClass+" flex-1 !px-1.5 !py-1"} onClick={()=>moveBlock(block.id,-1)} disabled={index===0}>↑</button><button data-hand-target="" className={buttonClass+" flex-1 !px-1.5 !py-1"} onClick={()=>moveBlock(block.id,1)} disabled={index===draft.blocks.length-1}>↓</button><button data-hand-target="" className={buttonClass+" !px-1.5 !py-1"} onClick={()=>removeBlock(block.id)}><Trash2 size={12}/></button></div></div>)}<div className="mt-4"><div className={labelClass}>Ajouter un outil</div><div className="space-y-1">{TOOLS.map((tool)=><button key={tool.id} data-hand-target="" onClick={()=>addTool(tool.id)} className="flex w-full items-center gap-2 rounded-xl border border-transparent px-2 py-2 text-left text-xs text-[var(--ml-text)] hover:border-[var(--ml-border)] hover:bg-[var(--ml-bg)]"><span className="text-[var(--ml-primary)]">{tool.icon}</span><span className="min-w-0 flex-1"><b className="block">{tool.title}</b><small className="text-[10px] text-[var(--ml-muted)]">{tool.detail}</small></span><Plus size={13}/></button>)}</div></div></aside><main data-lesson-scroll="" className="min-h-0 overflow-y-auto p-4">{activeBlock?<div className="space-y-3"><div className="flex items-center justify-between"><div><div className="text-sm font-bold text-[var(--ml-text)]">Configuration de l'activité</div><div className="text-[10px] text-[var(--ml-muted)]">Définissez le mode et les options de cet outil.</div></div><button data-hand-target="" className={buttonClass+" !px-2"} onClick={()=>setActiveBlockId(null)}>Fermer</button></div><label><span className={labelClass}>Nom affiché</span><input data-hand-target="" className={inputClass} value={activeBlock.title} onChange={(e)=>updateBlock(activeBlock.id,{title:e.target.value})}/></label><div className="grid gap-2 sm:grid-cols-2"><label><span className={labelClass}>Mode pédagogique</span><select data-hand-target="" className={inputClass} value={activeBlock.mode} onChange={(e)=>updateBlock(activeBlock.id,{mode:e.target.value as LessonMode})}><option value="demonstration">Démonstration</option><option value="exploration">Exploration</option><option value="challenge">Challenge</option></select></label><label><span className={labelClass}>Difficulté</span><select data-hand-target="" className={inputClass} value={activeBlock.difficulty} onChange={(e)=>updateBlock(activeBlock.id,{difficulty:e.target.value as LessonToolBlock["difficulty"]})}><option value="beginner">Débutant</option><option value="intermediate">Intermédiaire</option><option value="advanced">Avancé</option></select></label></div><label className="flex items-center gap-2 text-xs text-[var(--ml-text)]"><input data-hand-target="" type="checkbox" checked={activeBlock.showHints} onChange={(e)=>updateBlock(activeBlock.id,{showHints:e.target.checked})}/> Afficher les indications dans l'activité</label>{activeBlock.mode==="challenge"&&<label><span className={labelClass}>Consigne du défi</span><textarea data-hand-target="" className={inputClass+" min-h-[76px]"} value={activeBlock.challenge} onChange={(e)=>updateBlock(activeBlock.id,{challenge:e.target.value})} placeholder="Décrivez le défi à réaliser…"/></label>}<div className="border-t border-[var(--ml-border)] pt-3"><LessonToolFrame block={activeBlock}><LessonToolContent block={activeBlock}/></LessonToolFrame></div></div>:<div className="flex min-h-[280px] flex-col items-center justify-center text-center"><Layers size={34} className="mb-3 text-[var(--ml-muted)]"/><div className="text-sm font-semibold text-[var(--ml-text)]">Composez votre leçon</div><div className="mt-1 max-w-sm text-xs text-[var(--ml-muted)]">Ajoutez un outil depuis la colonne de gauche, puis sélectionnez-le pour configurer son mode, sa difficulté et ses options.</div></div>}</main></div>:<div className="flex min-h-0 flex-1 flex-col overflow-hidden"><div className="flex items-center justify-between border-b border-[var(--ml-border)] px-4 py-2"><div className="min-w-0"><div className="text-sm font-bold text-[var(--ml-text)]">{draft?.title}</div><div className="text-[10px] text-[var(--ml-muted)]">Activité {activeRunIndex+1} / {draft?.blocks.length}</div></div><button data-hand-target="" className={buttonClass} onClick={()=>setView("builder")}><ArrowLeft size={13}/> Retour à l'édition</button></div>{currentRunBlock&&<div data-lesson-scroll="" className="min-h-0 flex-1 overflow-y-auto p-4"><LessonToolFrame block={currentRunBlock}><LessonToolContent block={currentRunBlock}/></LessonToolFrame></div>}<div className="flex shrink-0 items-center justify-between border-t border-[var(--ml-border)] p-3"><button data-hand-target="" className={buttonClass} disabled={activeRunIndex===0} onClick={()=>setActiveRunIndex((i)=>Math.max(0,i-1))}>Précédent</button><div className="flex gap-1.5">{draft?.blocks.map((b,i)=><button key={b.id} data-hand-target="" title={b.title} className={`h-2.5 w-2.5 rounded-full ${i===activeRunIndex?"bg-[var(--ml-primary)]":"bg-[var(--ml-border)]"}`} onClick={()=>setActiveRunIndex(i)}/>)}</div><button data-hand-target="" className={primaryClass} disabled={!draft||activeRunIndex>=draft.blocks.length-1} onClick={()=>setActiveRunIndex((i)=>Math.min((draft?.blocks.length??1)-1,i+1))}>Suivant <ArrowRight size={13}/></button></div></div>}
    <footer className="flex shrink-0 items-center justify-between border-t border-[var(--ml-border)] px-4 py-2"><span className="text-[10px] text-[var(--ml-muted)]">Les leçons sont sauvegardées localement sur cet appareil.</span>{view==="builder"&&draft&&<div className="flex gap-2"><button data-hand-target="" className={buttonClass} disabled={!draft.blocks.length} onClick={addDraftToCanvas}><Layers size={13}/> Ajouter au tableau</button><button data-hand-target="" className={primaryClass} disabled={!draft.blocks.length} onClick={runLesson}><Play size={13}/> Aperçu de la leçon</button></div>}{view==="run"&&<button data-hand-target="" className={buttonClass} onClick={()=>void saveDraft()}>Enregistrer les modifications</button>}</footer>
  </div>;
};
