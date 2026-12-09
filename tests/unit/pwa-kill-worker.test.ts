import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('PWA explicit rollback worker', () => {
  it('stages a kill worker that removes only owned caches and never intercepts private requests or reloads clients', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'tarelka-kill-'));
    try {
      const path = join(folder, 'sw.js');
      execFileSync(process.execPath, ['scripts/pwa/generate-kill-worker.mjs', path]);
      const source = readFileSync(path, 'utf8');
      const handlers: Record<string, (event: { waitUntil: (promise: Promise<unknown>) => void }) => void> = {};
      const removed: string[] = []; let activations = 0, claims = 0;
      vm.runInNewContext(source, { self: { addEventListener: (name: string, handler: typeof handlers[string]) => { handlers[name] = handler; },
        skipWaiting: async () => { activations++; }, clients: { claim: async () => { claims++; } } },
      caches: { keys: async () => ['n4-tarelka-public-v1-0123456789abcdef', 'n4-tarelka-public-v9-fedcba9876543210', 'unrelated-cache'],
        delete: async (name: string) => { removed.push(name); return true; } } });
      let work: Promise<unknown> = Promise.resolve();
      handlers.install!({ waitUntil: promise => { work = promise; } }); await work;
      handlers.activate!({ waitUntil: promise => { work = promise; } }); await work;
      expect(activations).toBe(1); expect(claims).toBe(1); expect(removed.sort()).toEqual(['n4-tarelka-public-v1-0123456789abcdef', 'n4-tarelka-public-v9-fedcba9876543210']);
      expect(Object.keys(handlers).sort()).toEqual(['activate', 'install', 'message']);
      expect(spawnSync(process.execPath, ['scripts/pwa/generate-kill-worker.mjs', path]).status).not.toBe(0);
      expect(spawnSync(process.execPath, ['scripts/pwa/generate-kill-worker.mjs', fileURLToPath(new URL('../../apps/web/public/sw.js', import.meta.url))]).status).not.toBe(0);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
});
