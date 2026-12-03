export const SLOT_DURATION_MS = 180000; // 3 minutes

export function getTimeSlot(nowMs = Date.now()): number {
  return Math.floor(nowMs / SLOT_DURATION_MS);
}

export function getSlotSecondsRemaining(nowMs = Date.now()): number {
  const elapsed = nowMs % SLOT_DURATION_MS;
  return Math.max(1, Math.ceil((SLOT_DURATION_MS - elapsed) / 1000));
}

function fnv1aHash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function deriveRoomPin(sessionId: string, secret: string, slot: number): string {
  const h = fnv1aHash(`PIN:${sessionId}:${secret}:${slot}`);
  return String(10 + (h % 90)); // 10..99
}

export function deriveSlotToken(sessionId: string, secret: string, slot: number): string {
  const h1 = fnv1aHash(`TOK1:${sessionId}:${secret}:${slot}`).toString(16).padStart(8, "0");
  const h2 = fnv1aHash(`TOK2:${secret}:${slot}:${sessionId}`).toString(16).padStart(4, "0");
  return `${h1}${h2}`.slice(0, 10).toUpperCase();
}

export function getNtfyTopic(sessionId: string, secret: string): string {
  const tag = fnv1aHash(`${sessionId}:${secret}`).toString(36).slice(0, 6);
  return `sc-usthb-${sessionId.toLowerCase()}-${tag}`;
}

export function verifyCheckin(params: {
  sessionId: string;
  secret: string;
  slot: number;
  sig: string;
  pinInput: string;
  nowMs?: number;
}): { ok: boolean; reason?: string } {
  const nowSlot = getTimeSlot(params.nowMs);
  // Tolérance : créneau actuel ou précédent (max ~30s) pour laisser le temps de taper le code
  if (Math.abs(nowSlot - params.slot) > 1) {
    return { ok: false, reason: "QR Code expiré ! Scannez à nouveau le tableau en direct." };
  }
  const expectedSig = deriveSlotToken(params.sessionId, params.secret, params.slot);
  if (params.sig !== expectedSig) {
    return { ok: false, reason: "Signature QR invalide." };
  }
  const expectedPinCurrent = deriveRoomPin(params.sessionId, params.secret, nowSlot);
  const expectedPinSlot = deriveRoomPin(params.sessionId, params.secret, params.slot);
  const cleanPin = params.pinInput.trim();
  if (cleanPin !== expectedPinCurrent && cleanPin !== expectedPinSlot) {
    return { ok: false, reason: "Code salle incorrect. Regardez le code projeté sur le tableau !" };
  }
  return { ok: true };
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
