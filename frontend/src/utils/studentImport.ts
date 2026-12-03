import * as XLSX from "xlsx";
import { Student } from "@/services/mock/types";

/**
 * Parse an Excel (.xlsx / .xls) or CSV/TXT file into a list of Student records.
 * Pure client-side parsing using SheetJS (xlsx).
 */
export async function parseStudentsFile(file: File): Promise<Student[]> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const students: Student[] = [];

  if (ext === "xlsx" || ext === "xls") {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) return [];
    const sheet = wb.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });

    for (const row of rows) {
      if (!Array.isArray(row) || row.length === 0) continue;
      const cells = row.map((c) => String(c ?? "").trim()).filter(Boolean);
      if (cells.length === 0) continue;

      const firstLower = cells[0].toLowerCase();
      if (["nom", "name", "etudiant", "étudiant", "matricule", "id"].includes(firstLower)) {
        continue; // Skip header row
      }

      // If first cell looks like a numeric ID/matricule and there's a second cell, use second as fullName
      const hasMatricule = cells.length >= 2 && /^\d+$/.test(cells[0]);
      const matricule = hasMatricule ? cells[0] : `ETU-${students.length + 1}`;
      const fullName = hasMatricule ? cells[1] : cells[0];
      const group = hasMatricule ? cells[2] || "G1" : cells[1] || "G1";

      if (fullName) {
        students.push({
          id: `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          matricule,
          fullName,
          group,
          email: "",
        });
      }
    }
    return students;
  }

  // CSV / TXT fallback
  const text = await file.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  for (const line of lines) {
    const parts = line.split(/[;,\t]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const firstLower = parts[0].toLowerCase();
    if (["nom", "name", "etudiant", "étudiant", "matricule", "id"].includes(firstLower)) continue;

    const hasMatricule = parts.length >= 2 && /^\d+$/.test(parts[0]);
    const matricule = hasMatricule ? parts[0] : `ETU-${students.length + 1}`;
    const fullName = hasMatricule ? parts[1] : parts[0];
    const group = hasMatricule ? parts[2] || "G1" : parts[1] || "G1";

    if (fullName) {
      students.push({
        id: `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        matricule,
        fullName,
        group,
        email: "",
      });
    }
  }

  return students;
}
