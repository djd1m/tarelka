import type { PwaCategory, PwaPushPayload } from '@n4/shared';

/**
 * One pure implementation for the preview and generated, self-contained worker.
 * Keep runtime dependencies inside the factory: the public worker never imports
 * application bundles, session readers or a remotely supplied display string.
 */
export function createNotificationProtocol() {
  const maximumBytes = 512;
  const maximumLifetimeMs = 15 * 60 * 1000;
  const allowedKeys = new Set(['v', 'event_id', 'expires_at', 'category', 'free_remaining']);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const utcDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

  // JSON.parse alone loses duplicate property names. This closed, flat protocol
  // also scans decoded names, including an escaped alias such as "\u0076".
  function flatKeysAreUnique(raw: string): boolean {
    let position = 0;
    const seen = new Set<string>();
    const space = () => { while (/[\t\n\r ]/.test(raw[position] ?? '\0')) position++; };
    const stringToken = (): string | null => {
      if (raw[position] !== '"') return null;
      const start = position++;
      while (position < raw.length) {
        const character = raw[position++];
        if (character === '\\') position++;
        else if (character === '"') return raw.slice(start, position);
      }
      return null;
    };
    space();
    if (raw[position++] !== '{') return false;
    space();
    if (raw[position] === '}') return false;
    while (position < raw.length) {
      space();
      const token = stringToken();
      if (token === null) return false;
      const key: unknown = JSON.parse(token);
      if (typeof key !== 'string' || seen.has(key)) return false;
      seen.add(key);
      space();
      if (raw[position++] !== ':') return false;
      space();
      if (raw[position] === '"') {
        if (stringToken() === null) return false;
      } else {
        const start = position;
        while (position < raw.length && raw[position] !== ',' && raw[position] !== '}') {
          if (raw[position] === '{' || raw[position] === '[') return false;
          position++;
        }
        if (position === start) return false;
      }
      space();
      if (raw[position] === ',') { position++; continue; }
      if (raw[position++] !== '}') return false;
      space();
      return position === raw.length;
    }
    return false;
  }

  function parse(raw: unknown, nowMs: number = Date.now()): PwaPushPayload | null {
    if (typeof raw !== 'string' || raw.length > maximumBytes || !Number.isFinite(nowMs)) return null;
    if (new TextEncoder().encode(raw).byteLength > maximumBytes) return null;
    try {
      const value: unknown = JSON.parse(raw);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
      if (!flatKeysAreUnique(raw)) return null;
      const fields = value as Record<string, unknown>;
      if (Object.keys(fields).some((key) => !allowedKeys.has(key))) return null;
      if (fields.v !== 1 || typeof fields.event_id !== 'string' || !uuid.test(fields.event_id)) return null;
      if (fields.category !== 'lunch' && fields.category !== 'dinner') return null;
      if (typeof fields.expires_at !== 'string' || !utcDate.test(fields.expires_at)) return null;
      const expiry = Date.parse(fields.expires_at);
      if (!Number.isFinite(expiry) || expiry <= nowMs || expiry > nowMs + maximumLifetimeMs) return null;
      const normalized = fields.expires_at.replace(/(?:\.(\d{1,3}))?Z$/, (_match, fraction: string | undefined) => `.${(fraction ?? '').padEnd(3, '0')}Z`);
      if (new Date(expiry).toISOString() !== normalized) return null;
      if ('free_remaining' in fields && (!Number.isInteger(fields.free_remaining) || typeof fields.free_remaining !== 'number' || fields.free_remaining < 0 || fields.free_remaining > 10)) return null;
      return fields as unknown as PwaPushPayload;
    } catch { return null; }
  }

  function format(category: PwaCategory, freeRemaining?: number): { title: string; body: string } {
    // Fail closed even when a caller bypasses TypeScript at runtime.
    if (category !== 'lunch' && category !== 'dinner') throw new TypeError('Invalid reminder category');
    if (freeRemaining !== undefined && (!Number.isInteger(freeRemaining) || freeRemaining < 0 || freeRemaining > 10)) throw new TypeError('Invalid remaining count');
    const question = category === 'lunch' ? 'А что у тебя на обед?' : 'А что у тебя на ужин?';
    let quota: string | undefined;
    if (freeRemaining === 0) quota = 'Бесплатные снимки закончились.';
    else if (freeRemaining === 1) quota = 'Остался 1 бесплатный снимок.';
    else if (freeRemaining !== undefined) quota = `Осталось ${freeRemaining} бесплатных ${freeRemaining <= 4 ? 'снимка' : 'снимков'}.`;
    return { title: 'Тарелка', body: quota === undefined ? question : `${question}\n${quota}` };
  }

  return { parse, format, maximumBytes, maximumLifetimeMs };
}
