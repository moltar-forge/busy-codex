export const STALE_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WARNING_MS = 24 * HOUR_MS;

type ExpirySnapshot = { updatedAt: number; resetExpiresAt?: number | null };

/** Expiring earned resets are distinct from the regular quota-window reset. */
export function resetExpiryAlert(data: ExpirySnapshot | null, now: number): { urgent: boolean; text: string } | null {
  if (!data || now - data.updatedAt > STALE_MS || typeof data.resetExpiresAt !== "number" || !isFinite(data.resetExpiresAt)) return null;
  const remainingMs = data.resetExpiresAt * 1000 - now;
  if (remainingMs <= 0 || remainingMs > WARNING_MS) return null;
  const urgent = remainingMs <= HOUR_MS;
  if (urgent) {
    const seconds = Math.ceil(remainingMs / 1000);
    const minutesPart = String(Math.floor(seconds / 60)).padStart(2, "0");
    const secondsPart = String(seconds % 60).padStart(2, "0");
    return { urgent, text: minutesPart + ":" + secondsPart };
  }
  const minutes = Math.ceil(remainingMs / 60000);
  return { urgent, text: Math.floor(minutes / 60) + "h" + minutes % 60 + "m" };
}
