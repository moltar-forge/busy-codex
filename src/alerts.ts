export const STALE_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WARNING_MS = 24 * HOUR_MS;

type ExpirySnapshot = { updatedAt: number; resetExpiresAt?: number | null };

/** Expiring earned resets are distinct from the regular quota-window reset. */
export function resetExpiryAlert(data: ExpirySnapshot | null, now: number): { urgent: boolean; warning: boolean; text: string } | null {
  if (!data || now - data.updatedAt > STALE_MS || typeof data.resetExpiresAt !== "number" || !isFinite(data.resetExpiresAt)) return null;
  const remainingMs = data.resetExpiresAt * 1000 - now;
  if (remainingMs <= 0) return null;
  const warning = remainingMs <= WARNING_MS;
  const urgent = remainingMs <= HOUR_MS;
  if (urgent) {
    const seconds = Math.ceil(remainingMs / 1000);
    const minutesPart = String(Math.floor(seconds / 60)).padStart(2, "0");
    const secondsPart = String(seconds % 60).padStart(2, "0");
    return { urgent, warning, text: minutesPart + ":" + secondsPart };
  }
  const minutes = Math.ceil(remainingMs / 60000);
  if (!warning) return { urgent, warning, text: Math.floor(minutes / 1440) + "d" + Math.floor(minutes / 60) % 24 + "h" };
  return { urgent, warning, text: Math.floor(minutes / 60) + "h" + minutes % 60 + "m" };
}

/** Only the early heads-up rotates; warnings remain pinned during the last day. */
export function resetExpiryPanel(data: ExpirySnapshot | null, now: number): ReturnType<typeof resetExpiryAlert> {
  const alert = resetExpiryAlert(data, now);
  return alert && !alert.warning && Math.floor(now / 30000) % 2 === 1 ? null : alert;
}
