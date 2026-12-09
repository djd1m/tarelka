/* global process */
import { writeFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';

// Stage an explicit rollback artifact; never overwrite the normal checkout worker.
const output = process.argv[2];
if (process.argv.length !== 3 || !output || !isAbsolute(output)
  || resolve(output) === fileURLToPath(new URL('../../apps/web/public/sw.js', import.meta.url))) {
  throw new Error('Provide an absolute staging output outside the normal public/sw.js');
}
const source = `// Explicit rollback worker. Serve at the SAME /sw.js URL.
'use strict';
async function retirePublicCaches() {
  const names = await caches.keys();
  await Promise.all(names.filter(name => /^n4-tarelka-public-v\\d{1,6}-[0-9a-f]{16}$/.test(name)).map(name => caches.delete(name)));
}
self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', event => { event.waitUntil((async () => {
  await self.clients.claim();
  await retirePublicCaches();
})()); });
self.addEventListener('message', event => {
  if(event.data && event.data.type === 'N4_RETIRE_PUBLIC_CACHE' && event.data.version === 1 && Object.keys(event.data).length === 2) {
    event.waitUntil(retirePublicCaches().then(() => { if(event.ports[0]) event.ports[0].postMessage({retired:true}); }));
  }
});
// Explicit retirement takes control but never navigates or reloads a client.
// No fetch/push interception, notification permission or private response storage.
`;
await writeFile(output, source, { flag: 'wx', mode: 0o644 });
