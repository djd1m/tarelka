import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fail, ok, type PwaCurrentState, type PwaDisabledState, type PwaPushDiagnostics, type PwaInstallationMetadata, type PwaOptInInput, type PwaPreferenceInput } from '@n4/shared';
import { SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import type { PushConfig } from './config.js';
import { object, parsePwaOptIn, parsePwaPreferenceUpdate, positiveInteger, PWA_UUID } from './validation.js';
export const PWA_INSTALL_COOKIE = 'n4_pwa_install';
interface Proof { readonly sessionHash: string; readonly installHash?: string }
interface Mutation extends Proof { readonly key: string; readonly requestHash: string }
/** Structural seam allows the root integration owner to wire @n4/db without cross-package source imports. */
export interface PwaRouteRepository {
  bootstrap(proof: Mutation): Promise<{ status: 200 | 201; data: PwaInstallationMetadata; issuedToken?: string }>;
  current(proof: Proof): Promise<PwaCurrentState>;
  diagnostics(proof: Proof): Promise<PwaPushDiagnostics | null>;
  optIn(proof: Mutation, input: PwaOptInInput): Promise<PwaCurrentState>;
  preferences(proof: Mutation, input: PwaPreferenceInput): Promise<PwaCurrentState>;
  disable(proof: Mutation, expectedGeneration: number): Promise<PwaDisabledState>;
}
export interface PwaRouteDeps {
  readonly isPilotOwner?: (request: FastifyRequest) => Promise<boolean>;
  readonly repository: PwaRouteRepository; readonly config: PushConfig; readonly appOrigin: string;
  /** Existing Caddy-aware, truncated prefix resolver; never trust a new client actor/IP field. */
  readonly ipKeyOf: (request: FastifyRequest) => string;
}
function hash(value: string): string { return createHash('sha256').update(value).digest('hex'); }
function token(value: unknown): value is string { return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value; }
function headers(reply: FastifyReply): void { reply.header('Cache-Control', 'private, no-store'); reply.header('Referrer-Policy', 'no-referrer'); }
/** Root registers before its general limiter so even its early429 remains private. */
export function registerPwaPrivacy(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.url?.startsWith('/api/v1/pwa/')) headers(reply);
  });
}
function proof(request: FastifyRequest): Proof | null {
  const session = request.cookies[SESSION_COOKIE_NAME], install = request.cookies[PWA_INSTALL_COOKIE];
  if (!token(session)) return null;
  return { sessionHash: hash(session), ...(token(install) ? { installHash: hash(install) } : {}) };
}
function requestProof(request: FastifyRequest): Mutation | null {
  const p = proof(request), key = request.headers['idempotency-key'];
  if (!p || typeof key !== 'string' || !PWA_UUID.test(key)) return null;
  return { ...p, key, requestHash: hash(JSON.stringify(request.body)) };
}
interface Counter { count: number; until: number }
function mutationLimiter(): (kind: 'ip' | 'install', key: string) => boolean {
  const counters = new Map<string, Counter>();
  return (kind, key) => {
    const now = Date.now(), limit = kind === 'ip' ? 20 : 5, mapKey = `${kind}:${key}`;
    const old = counters.get(mapKey);
    if (old && old.until > now) { old.count += 1; return old.count <= limit; }
    if (counters.size >= 10000) {
      for (const [k, counter] of counters) if (counter.until <= now) counters.delete(k);
      if (counters.size >= 10000) return false;
    }
    counters.set(mapKey, { count: 1, until: now + 60000 }); return true;
  };
}
export function registerPwaRoutes(app: FastifyInstance, deps: PwaRouteDeps): void {
  // Validate once; accepting arbitrary origin strings here would make the CSRF comparison cosmetic.
  const origin = new URL(deps.appOrigin);
  if (origin.protocol !== 'https:' || origin.origin !== deps.appOrigin || origin.username || origin.password) throw new Error('pwa_invalid_origin');
  const consume = mutationLimiter();
  const pilotAllows = async (request: FastifyRequest) => deps.config.mode !== 'pilot'
    || (proof(request) !== null && await deps.isPilotOwner?.(request) === true);
  app.register(async scope => {
    scope.addHook('onRequest', async (request, reply) => {
      headers(reply);
      if (request.headers.authorization !== undefined) return reply.code(401).send(fail('unauthorized', 'Нужна сессия браузера.'));
      if (request.url.includes('?')) return reply.code(422).send(fail('pwa_invalid_body', 'Параметры адреса не поддерживаются.'));
      if (request.method === 'GET') return;
      const install = request.cookies[PWA_INSTALL_COOKIE];
      if (!consume('ip', deps.ipKeyOf(request)) || (token(install) && !consume('install', hash(install)))) {
        reply.header('Retry-After', '60'); return reply.code(429).send(fail('rate_limited', 'Попробуйте через минуту.'));
      }
      const site = request.headers['sec-fetch-site'];
      if (request.headers.origin !== deps.appOrigin || (site !== undefined && site !== 'same-origin' && site !== 'none')) return reply.code(403).send(fail('origin_forbidden', 'Откройте настройки в приложении.'));
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) return reply.code(422).send(fail('pwa_invalid_body', 'Неверный формат запроса.'));
      // A user may always turn off an existing subscription, even after losing pilot access.
      if (request.method !== 'DELETE' && !await pilotAllows(request)) {
        return reply.code(503).send(fail('pwa_push_unavailable', 'Напоминания пока выключены.'));
      }
    });
    scope.setErrorHandler((error: unknown, _request, reply) => {
      if (typeof error === 'object' && error !== null && 'code' in error && 'status' in error
        && typeof error.code === 'string' && /^(?:pwa_[a-z_]+|unauthorized)$/.test(error.code)
        && [401, 404, 409, 422, 429, 503].includes(error.status as number)) {
        return reply.code(error.status as number).send(fail(error.code, 'Не удалось сохранить настройки. Обновите страницу.'));
      }
      // Parsing, crypto/provider validation and internal DB failures never echo raw values/errors.
      if (error instanceof Error && (/^(?:pwa_invalid_body|push_invalid_)/.test(error.message)
        || ('code' in error && ['FST_ERR_CTP_INVALID_JSON_BODY', 'FST_ERR_CTP_EMPTY_JSON_BODY', 'FST_ERR_CTP_BODY_TOO_LARGE'].includes(String(error.code))))) {
        return reply.code(422).send(fail('pwa_invalid_body', 'Проверьте выбранные настройки.'));
      }
      return reply.code(503).send(fail('pwa_unavailable', 'Напоминания сейчас недоступны.'));
    });
    scope.get('/api/v1/pwa/capabilities', async (request, reply) => reply.send(ok(deps.config.mode === 'disabled' || !await pilotAllows(request)
      ? { available: false, reason: 'disabled' }
      : { available: true, reason: 'available', public_key: deps.config.publicKey, vapid_key_id: deps.config.vapidKeyId })));
    scope.post('/api/v1/pwa/installations/current', { bodyLimit: 8192 }, async (request, reply) => {
      object(request.body, []);
      const p = requestProof(request); if (!p) return reply.code(proof(request) ? 422 : 401).send(fail('unauthorized', 'Нужна сессия и ключ запроса.'));
      const result = await deps.repository.bootstrap(p);
      if (result.issuedToken) reply.setCookie(PWA_INSTALL_COOKIE, result.issuedToken, { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: 90 * 86400 });
      return reply.code(result.status).send(ok(result.data));
    });
    // Keep /current byte-compatible with installed clients that reject extra fields.
    scope.get('/api/v1/pwa/current/diagnostics', async (request, reply) => {
      const p = proof(request);
      const data = deps.config.mode !== 'disabled' && p?.installHash && await deps.isPilotOwner?.(request) === true
        ? await deps.repository.diagnostics(p) : null;
      if (!data) return reply.code(404).send(fail('pwa_not_found', 'Проверка напоминаний недоступна.'));
      return reply.send(ok(data));
    });
    scope.get('/api/v1/pwa/current', async (request, reply) => {
      const p = proof(request); if (!p) return reply.code(401).send(fail('unauthorized', 'Нужна сессия браузера.'));
      return reply.send(ok(await deps.repository.current(p)));
    });
    scope.put('/api/v1/pwa/current/opt-in', { bodyLimit: 8192 }, async (request, reply) => {
      const p = requestProof(request); if (!p) return reply.code(proof(request) ? 422 : 401).send(fail('unauthorized', 'Нужна сессия и ключ запроса.'));
      if (deps.config.mode === 'disabled') return reply.code(503).send(fail('pwa_push_unavailable', 'Напоминания пока выключены.'));
      const input = parsePwaOptIn(request.body, deps.config); return reply.send(ok(await deps.repository.optIn(p, input)));
    });
    scope.put('/api/v1/pwa/current/preferences', { bodyLimit: 8192 }, async (request, reply) => {
      const p = requestProof(request); if (!p) return reply.code(proof(request) ? 422 : 401).send(fail('unauthorized', 'Нужна сессия и ключ запроса.'));
      return reply.send(ok(await deps.repository.preferences(p, parsePwaPreferenceUpdate(request.body))));
    });
    scope.delete('/api/v1/pwa/current/subscription', { bodyLimit: 8192 }, async (request, reply) => {
      const p = requestProof(request); if (!p) return reply.code(proof(request) ? 422 : 401).send(fail('unauthorized', 'Нужна сессия и ключ запроса.'));
      const input = object(request.body, ['expected_generation']); return reply.send(ok(await deps.repository.disable(p, positiveInteger(input.expected_generation))));
    });
  });
}
