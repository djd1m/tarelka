import { freshCaptureMs } from './smart-offer';

const key = 'tarelka:camera-offer';
async function fingerprint(scanId: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scanId));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

/** One tab, one navigation. No image, account, URL or raw scan ID is retained. */
export async function markFreshCapture(scanId: string, at?: number): Promise<void> {
  try {
    sessionStorage.removeItem(key);
    if (at !== undefined) sessionStorage.setItem(key, JSON.stringify({ scan: await fingerprint(scanId), at }));
  } catch { /* Optional suggestion must never prevent navigation after upload. */ }
}

export async function takeFreshCapture(scanId: string, now = Date.now()): Promise<number | null> {
  try {
    const value = sessionStorage.getItem(key);
    if (!value) return null;
    sessionStorage.removeItem(key);
    const { scan, at } = JSON.parse(value) as { scan: string; at: number };
    if (!Number.isSafeInteger(at) || at > now || now - at > freshCaptureMs) return null;
    return scan === await fingerprint(scanId) ? at : null;
  } catch { return null; }
}
