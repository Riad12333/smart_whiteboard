import React, { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Edit3,
  Eye,
  FileText,
  Folder,
  Image as ImageIcon,
  Play,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  StatusBadge,
  Toast,
} from "@/components/ui/DesignSystem";
import { CourseService, LibraryService } from "@/services/mock/services";
import { idbGetFile } from "@/services/storage";
import { DocumentType, LibraryDocument } from "@/services/mock/types";

export const LibraryPage: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [docs, setDocs] = useState<LibraryDocument[]>(() => LibraryService.list());
  const courses = CourseService.list();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | DocumentType>("all");
  const [folderFilter, setFolderFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"date" | "name" | "size">("date");
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<LibraryDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryDocument | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<LibraryDocument | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const folders = useMemo(() => {
    const set = new Set(docs.map((d) => d.folder));
    return ["all", ...Array.from(set)];
  }, [docs]);

  const filteredDocs = useMemo(() => {
    return docs
      .filter((d) => {
        if (onlyFavorites && !d.favorite) return false;
        if (typeFilter !== "all" && d.type !== typeFilter) return false;
        if (folderFilter !== "all" && d.folder !== folderFilter) return false;
        if (search.trim() && !d.name.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "name") return a.name.localeCompare(b.name);
        if (sortBy === "size") return b.sizeBytes - a.sizeBytes;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [docs, onlyFavorites, typeFilter, folderFilter, search, sortBy]);

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      for (const f of Array.from(files)) {
        await LibraryService.importFile(f, folderFilter === "all" ? "Importés" : folderFilter);
      }
      setDocs(LibraryService.list());
      showToast(`${files.length} document(s) importé(s) dans IndexedDB`);
    } catch (err: any) {
      setErrorMsg(`Erreur d'importation : ${err?.message ?? "inconnue"}`);
    } finally {
      setLoading(false);
    }
  };

  const openPreview = async (doc: LibraryDocument) => {
    setPreviewDoc(doc);
    setPreviewUrl(null);
    LibraryService.update(doc.id, { lastOpenedAt: new Date().toISOString() });
    setDocs(LibraryService.list());

    if (doc.hasBinary) {
      const record = await idbGetFile(doc.id);
      if (record) {
        setPreviewUrl(URL.createObjectURL(record.blob));
      }
    } else if (doc.sampleUrl) {
      setPreviewUrl(doc.sampleUrl);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Bibliothèque de cours</h1>
            <StatusBadge tone="ok">IndexedDB Local</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Importez vos PDF, images et présentations pour les annoter dans le Teaching Studio.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp,.ppt,.pptx,.doc,.docx"
          className="hidden"
          onChange={(e) => handleImportFiles(e.target.files)}
        />
        <Button variant="primary" size="lg" onClick={() => fileInputRef.current?.click()} actionId="library:import">
          <Upload className="w-5 h-5" />
          <span>Importer un document</span>
        </Button>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleImportFiles(e.dataTransfer.files);
        }}
        className={`border-2 border-dashed rounded-2xl p-6 text-center sc-transition ${
          dragActive
            ? "border-[var(--sc-accent)] bg-[var(--sc-accent-light)]"
            : "border-[var(--sc-border)] bg-[var(--sc-surface)]"
        }`}
      >
        <Upload className="w-8 h-8 mx-auto text-[var(--sc-accent)] mb-2" />
        <p className="font-medium">Glissez-déposez vos PDF, PNG/JPG ou présentations ici</p>
        <p className="text-xs text-[var(--sc-text-meta)] mt-1">
          Stockage 100% local dans votre navigateur (IndexedDB).
        </p>
      </div>

      {loading && <LoadingSkeleton label="Importation dans IndexedDB en cours..." />}
      {errorMsg && <ErrorState message={errorMsg} onRetry={() => setErrorMsg(null)} />}

      {/* Search & Filters */}
      <Card>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Input label="Rechercher" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom du fichier..." />
          <Select
            label="Dossier"
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            options={folders.map((f) => ({ value: f, label: f === "all" ? "Tous les dossiers" : f }))}
          />
          <Select
            label="Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as any)}
            options={[
              { value: "all", label: "Tous les types" },
              { value: "pdf", label: "PDF" },
              { value: "image", label: "Images (PNG/JPG)" },
              { value: "pptx", label: "PowerPoint" },
              { value: "doc", label: "Documents" },
            ]}
          />
          <Select
            label="Trier par"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            options={[
              { value: "date", label: "Date (récent)" },
              { value: "name", label: "Nom (A-Z)" },
              { value: "size", label: "Taille" },
            ]}
          />
          <Button
            variant={onlyFavorites ? "primary" : "secondary"}
            onClick={() => setOnlyFavorites(!onlyFavorites)}
            actionId="library:favorites"
          >
            <Star className="w-4 h-4" />
            <span>Favoris</span>
          </Button>
        </div>
      </Card>

      {/* Documents List */}
      {filteredDocs.length === 0 ? (
        <EmptyState
          title="Aucun document trouvé"
          description="Modifiez vos filtres ou importez un nouveau fichier."
          action={
            <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
              Importer un fichier
            </Button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocs.map((doc) => (
            <Card key={doc.id}>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {doc.type === "image" ? (
                    <ImageIcon className="w-6 h-6 text-[var(--sc-accent)] shrink-0" />
                  ) : (
                    <FileText className="w-6 h-6 text-[var(--sc-accent)] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold truncate" title={doc.name}>
                      {doc.name}
                    </div>
                    <div className="text-xs text-[var(--sc-text-meta)] flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5" /> {doc.folder} • {formatSize(doc.sizeBytes)}
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Favori"
                  onClick={() => setDocs(LibraryService.update(doc.id, { favorite: !doc.favorite }))}
                >
                  <Star className={`w-4 h-4 ${doc.favorite ? "fill-amber-400 text-amber-500" : ""}`} />
                </Button>
              </div>

              <div className="mb-3">
                <Select
                  label="Cours associé"
                  value={doc.courseId ?? ""}
                  onChange={(e) => {
                    setDocs(LibraryService.update(doc.id, { courseId: e.target.value || undefined }));
                    showToast("Association mise à jour");
                  }}
                  options={[
                    { value: "", label: "Non associé" },
                    ...courses.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>

              <div className="flex flex-wrap gap-2 sc-action-group">
                <Button size="sm" variant="primary" onClick={() => navigate(`/studio?doc=${doc.id}`)}>
                  <Play className="w-4 h-4" /> Studio
                </Button>
                <Button size="sm" variant="secondary" onClick={() => openPreview(doc)}>
                  <Eye className="w-4 h-4" /> Aperçu
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Renommer"
                  onClick={() => {
                    setRenameTarget(doc);
                    setRenameVal(doc.name);
                  }}
                >
                  <Edit3 className="w-4 h-4" />
                </Button>
                <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => setDeleteTarget(doc)}>
                  <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={`Aperçu — ${previewDoc?.name ?? ""}`}
        maxWidth="max-w-3xl"
      >
        {previewDoc?.type === "image" && previewUrl ? (
          <img src={previewUrl} alt={previewDoc.name} className="max-h-[65vh] mx-auto rounded-lg border border-[var(--sc-border)]" />
        ) : previewDoc?.type === "pdf" && previewUrl ? (
          <iframe src={previewUrl} title={previewDoc.name} className="w-full h-[65vh] rounded-lg border border-[var(--sc-border)]" />
        ) : (
          <div className="p-6 text-center text-[var(--sc-text-secondary)]">
            Aperçu direct disponible après importation du fichier local (PDF ou Image). Ouvrez le Studio pour l'annoter.
          </div>
        )}
      </Modal>

      {/* Rename Modal */}
      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Renommer le document">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renameTarget && renameVal.trim()) {
              setDocs(LibraryService.update(renameTarget.id, { name: renameVal.trim() }));
              setRenameTarget(null);
              showToast("Document renommé");
            }
          }}
          className="space-y-4"
        >
          <Input label="Nouveau nom" value={renameVal} onChange={(e) => setRenameVal(e.target.value)} />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Renommer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce document ?"
        message={`« ${deleteTarget?.name ?? ""} » sera retiré de la bibliothèque locale.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            setDocs(await LibraryService.remove(deleteTarget.id));
            setDeleteTarget(null);
            showToast("Document supprimé");
          }
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
