import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbPool } from '@n4/db';
import { fail, ok, type Logger } from '@n4/shared';
import { recordServiceEvent } from '../analytics/record-event.js';
import { scanOwnerSql } from '../scan-access.js';
import { requireSession } from './scans.js';
import type { LentaGateway } from '../shopping/lenta-mcp.js';
import { LentaShoppingError, LentaShoppingService } from '../shopping/lenta-shopping.js';

interface Deps { readonly pool: DbPool; readonly lenta: LentaGateway; readonly logger?: Logger }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerLentaShoppingRoutes(app: FastifyInstance, { pool, lenta, logger }: Deps): void {
  const service = new LentaShoppingService({
    lenta,
    async loadScan({ scanId, sessionId, accountId }) {
      const result = await pool.query<{ status: string; items: unknown }>(
        `SELECT r.status::text AS status, r.items FROM recognition r
         WHERE r.id = $1 AND ${scanOwnerSql('r', '$2', '$3')}`, [scanId, sessionId, accountId],
      );
      const row = result.rows[0];
      // Preserve the erasure response during an in-flight lookup only for the caller's own account.
      if (!row && accountId !== null) {
        const erasing = await pool.query(
          `SELECT 1 FROM device_session ds JOIN account a ON a.id = ds.account_id
           WHERE ds.id = $1 AND a.id = $2 AND a.status <> 'active'`, [sessionId, accountId],
        );
        if (erasing.rowCount) throw new LentaShoppingError(403, 'account_erasing', 'Аккаунт удаляется. Подбор недоступен.');
      }
      return row ?? null;
    },
  });
  const handle = (method: 'stores' | 'products' | 'cartLink') => async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const session = await requireSession(request, pool);
      if (!session) return reply.code(401).send(fail('unauthenticated', 'Сессия отсутствует.'));
      if (!UUID.test(request.params.id)) return reply.code(404).send(fail('not_found', 'Скан не найден.'));
      if (session.accountId !== null && session.accountStatus !== 'active') return reply.code(403).send(fail('account_erasing', 'Аккаунт удаляется. Подбор недоступен.'));
      const result = await service[method]({ scanId: request.params.id, sessionId: session.deviceSessionId, accountId: session.accountId }, request.body);
      const event = ({ stores: 'lenta_stores_ready', products: 'lenta_products_ready', cartLink: 'lenta_cart_ready' } as const)[method];
      const available = method === 'stores' ? 'stores' in result && result.stores.length > 0
        : method === 'products' ? 'lines' in result && result.lines.some((line) => line.products.length > 0) : true;
      if (available) await recordServiceEvent(pool, event, session.deviceSessionId, request.params.id).catch(() => logger?.warn('analytics_write_failed', {}));
      return reply.code(200).send(ok(result));
    } catch (error) {
      if (error instanceof LentaShoppingError) return reply.code(error.statusCode).send(fail(error.code, error.message));
      // Neither upstream messages nor entered addresses reach the generic error logger.
      return reply.code(503).send(fail('lenta_unavailable', 'Лента сейчас не отвечает. Попробуйте позже.'));
    }
  };
  app.post('/api/v1/scans/:id/lenta/stores', { bodyLimit: 16 * 1024 }, handle('stores'));
  app.post('/api/v1/scans/:id/lenta/products', { bodyLimit: 16 * 1024 }, handle('products'));
  app.post('/api/v1/scans/:id/lenta/cart-link', { bodyLimit: 16 * 1024 }, handle('cartLink'));
}
