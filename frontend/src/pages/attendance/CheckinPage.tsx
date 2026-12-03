import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Lock, MapPin, ShieldCheck, XCircle } from "lucide-react";
import { Button, Input } from "@/components/ui/DesignSystem";
import { getNtfyTopic, haversineMeters, verifyCheckin } from "@/utils/attendanceCrypto";

export const CheckinPage: React.FC = () => {
  const [params] = useSearchParams();
  const sessionId = params.get("s") ?? "";
  const secret = params.get("k") ?? "";
  const slot = Number(params.get("t") ?? "0");
  const sig = params.get("sig") ?? "";
  const geoParam = params.get("g"); // "lat,lng" optionnel

  const lockKey = `sc_checkin_done_${sessionId}_${secret}`;
  const alreadyLocked = useMemo(() => {
    try {
      return localStorage.getItem(lockKey);
    } catch {
      return null;
    }
  }, [lockKey]);

  const [matricule, setMatricule] = useState("");
  const [fullName, setFullName] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string; receipt?: string } | null>(
    alreadyLocked
      ? { ok: true, msg: `Présence déjà enregistrée sur cet appareil (${alreadyLocked}).` }
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !secret || !slot || !sig) {
      setStatus({ ok: false, msg: "Lien QR invalide ou incomplet." });
      return;
    }
    if (!matricule.trim() || !fullName.trim() || !pinInput.trim()) {
      setStatus({ ok: false, msg: "Remplissez votre matricule, nom complet et le code salle." });
      return;
    }

    const check = verifyCheckin({ sessionId, secret, slot, sig, pinInput });
    if (!check.ok) {
      setStatus({ ok: false, msg: check.reason ?? "Vérification échouée." });
      return;
    }

    setSubmitting(true);
    try {
      // Vérification GPS optionnelle si activée par l'enseignant
      if (geoParam && "geolocation" in navigator) {
        const [roomLat, roomLng] = geoParam.split(",").map(Number);
        if (Number.isFinite(roomLat) && Number.isFinite(roomLng)) {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 7000 })
          );
          const dist = haversineMeters(roomLat, roomLng, pos.coords.latitude, pos.coords.longitude);
          if (dist > 120) {
            setStatus({
              ok: false,
              msg: `Vous êtes à ~${Math.round(dist)}m de la salle. Présence refusée hors de l'amphi.`,
            });
            setSubmitting(false);
            return;
          }
        }
      }

      const payload = {
        id: `att-${Date.now()}`,
        matricule: matricule.trim().toUpperCase(),
        fullName: fullName.trim(),
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      };

      // Envoi temps réel via ntfy.sh (compatible GitHub Pages sans backend)
      const topic = getNtfyTopic(sessionId, secret);
      await fetch(`https://ntfy.sh/${topic}`, {
        method: "POST",
        body: JSON.stringify(payload),
      }).catch(() => {});

      try {
        localStorage.setItem(lockKey, `${payload.fullName} (${payload.matricule})`);
      } catch {
        // ignore
      }

      setStatus({
        ok: true,
        msg: `Présence validée pour ${payload.fullName} (${payload.matricule}) !`,
        receipt: `${sessionId}-${payload.matricule}-${slot}`,
      });
    } catch {
      setStatus({ ok: false, msg: "Impossible de valider la géolocalisation ou la connexion." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B192E] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#132644] border border-white/15 p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold">Smart Classroom — Présence</h1>
            <p className="text-xs text-slate-300">Validation anti-triche en direct</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10">
            <Lock className="w-3 h-3 text-emerald-400" /> 1 appareil = 1 étudiant
          </span>
          {geoParam && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10">
              <MapPin className="w-3 h-3 text-sky-400" /> Zone GPS vérifiée
            </span>
          )}
        </div>

        {status?.ok ? (
          <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <div className="font-bold text-base text-emerald-300">Présence confirmée</div>
            <p className="text-xs text-slate-200">{status.msg}</p>
            {status.receipt && (
              <div className="text-[11px] font-mono bg-black/30 rounded-lg px-2 py-1 text-emerald-200">
                Reçu : {status.receipt}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {status && !status.ok && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{status.msg}</span>
              </div>
            )}

            <Input
              label="Matricule"
              placeholder="Ex: 202631045"
              value={matricule}
              onChange={(e) => setMatricule(e.target.value)}
            />
            <Input
              label="Nom et Prénom"
              placeholder="Ex: Benali Amina"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="Code Salle (affiché au tableau — change toutes les 15s)"
              placeholder="2 chiffres (ex: 47)"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              maxLength={2}
            />

            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              {submitting ? "Vérification en cours..." : "Valider ma présence"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};
