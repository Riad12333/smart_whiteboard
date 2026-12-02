import React, { useMemo, useRef, useState } from "react";
import { Edit3, Plus, Trash2, Upload, Users } from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  Select,
  StatusBadge,
  Toast,
} from "@/components/ui/DesignSystem";
import { StudentService } from "@/services/mock/services";
import { Student } from "@/services/mock/types";

export const StudentsPage: React.FC = () => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [students, setStudents] = useState<Student[]>(() => StudentService.list());
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [matricule, setMatricule] = useState("");
  const [fullName, setFullName] = useState("");
  const [group, setGroup] = useState("G1");
  const [email, setEmail] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const groups = useMemo(() => ["all", ...Array.from(new Set(students.map((s) => s.group)))], [students]);

  const filtered = useMemo(() => {
    return students.filter((s) => {
      if (groupFilter !== "all" && s.group !== groupFilter) return false;
      if (
        search.trim() &&
        !s.fullName.toLowerCase().includes(search.toLowerCase()) &&
        !s.matricule.toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [students, groupFilter, search]);

  const openModal = (st?: Student) => {
    setEditing(st ?? null);
    setMatricule(st?.matricule ?? "");
    setFullName(st?.fullName ?? "");
    setGroup(st?.group ?? "G1");
    setEmail(st?.email ?? "");
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !matricule.trim()) return;
    if (editing) {
      const next = students.map((s) =>
        s.id === editing.id ? { ...s, matricule: matricule.trim(), fullName: fullName.trim(), group: group.trim(), email: email.trim() } : s
      );
      StudentService.saveAll(next);
      setStudents(next);
      showToast("Étudiant modifié");
    } else {
      const created: Student = {
        id: `stu-${Date.now()}`,
        matricule: matricule.trim(),
        fullName: fullName.trim(),
        group: group.trim() || "G1",
        email: email.trim(),
      };
      const next = [created, ...students];
      StudentService.saveAll(next);
      setStudents(next);
      showToast("Étudiant ajouté");
    }
    setModalOpen(false);
  };

  const handleCsvImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const imported: Student[] = [];
    for (const line of lines) {
      const parts = line.split(/[;,]/).map((p) => p.trim());
      if (parts.length >= 2 && !parts[0].toLowerCase().includes("matricule")) {
        imported.push({
          id: `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          matricule: parts[0],
          fullName: parts[1],
          group: parts[2] || "G1",
          email: parts[3] || "",
        });
      }
    }
    if (imported.length === 0) {
      showToast("CSV invalide : format attendu matricule,nom,groupe,email");
      return;
    }
    const next = [...imported, ...students];
    StudentService.saveAll(next);
    setStudents(next);
    showToast(`${imported.length} étudiant(s) importé(s)`);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Gestion des étudiants</h1>
            <StatusBadge tone="simulation">Simulation</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">Organisez vos groupes et importez vos listes CSV.</p>
        </div>

        <div className="flex flex-wrap gap-2 sc-action-group">
          <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => handleCsvImport(e.target.files?.[0])} />
          <Button variant="secondary" onClick={() => fileRef.current?.click()} actionId="students:import-csv">
            <Upload className="w-4 h-4" /> Importer CSV
          </Button>
          <Button variant="primary" onClick={() => openModal()} actionId="students:add">
            <Plus className="w-4 h-4" /> Ajouter
          </Button>
        </div>
      </div>

      <Card>
        <div className="grid sm:grid-cols-2 gap-3">
          <Input label="Rechercher (nom ou matricule)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select
            label="Groupe"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            options={groups.map((g) => ({ value: g, label: g === "all" ? "Tous les groupes" : `Groupe ${g}` }))}
          />
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState title="Aucun étudiant" description="Ajoutez un étudiant ou modifiez le filtre." />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((s) => (
            <Card key={s.id}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[var(--sc-accent)]" />
                  <div>
                    <div className="font-semibold">{s.fullName}</div>
                    <div className="text-xs text-[var(--sc-text-meta)]">
                      {s.matricule} • Groupe {s.group}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Modifier" onClick={() => openModal(s)}>
                    <Edit3 className="w-4 h-4" />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => setDeleteTarget(s)}>
                    <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                  </Button>
                </div>
              </div>
              {s.email && <p className="text-xs text-[var(--sc-text-secondary)] mt-2">{s.email}</p>}
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? "Modifier étudiant" : "Ajouter un étudiant"}>
        <form onSubmit={handleSave} className="space-y-3">
          <Input label="Matricule *" value={matricule} onChange={(e) => setMatricule(e.target.value)} />
          <Input label="Nom complet *" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <Input label="Groupe" value={group} onChange={(e) => setGroup(e.target.value)} />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cet étudiant ?"
        message={`Retirer ${deleteTarget?.fullName ?? ""} de la liste ?`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            const next = students.filter((x) => x.id !== deleteTarget.id);
            StudentService.saveAll(next);
            setStudents(next);
            setDeleteTarget(null);
            showToast("Étudiant supprimé");
          }
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
