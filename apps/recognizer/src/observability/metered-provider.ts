import type { DbPool } from '@n4/db';
import { ModelCallAborted, ModelDeadlineExceeded, type ModelProvider, type ModelUsage } from '../provider/types.js';

/** Record each fenced attempt before spending; missing responses remain visible as unknown. */
export function createMeteredProvider(pool: DbPool, inner: ModelProvider): ModelProvider {
  return {
    kind: inner.kind,
    async recognize(request) {
      if (!request.attemptId) throw new Error('Metered model call requires an attempt id');
      const started = await pool.query(
        `INSERT INTO model_usage_attempt (attempt_id, recognition_id, device_session_id, provider, model_role)
         SELECT $1, r.id, r.device_session_id, $2, $3 FROM recognition r WHERE r.id = $4
         ON CONFLICT (attempt_id) DO NOTHING RETURNING attempt_id`,
        [request.attemptId, inner.kind, request.model, request.scanId],
      );
      if (started.rowCount !== 1) throw new Error('Model attempt was already recorded or scan no longer exists');
      let observed = false;
      const saveUsage = async (usage: ModelUsage): Promise<void> => {
        await pool.query(
          `UPDATE model_usage_attempt SET model_name = $2, input_tokens = $3, output_tokens = $4, cost_usd = $5 WHERE attempt_id = $1`,
          [request.attemptId, usage.modelName, usage.inputTokens, usage.outputTokens, usage.costUsd],
        );
        observed = true;
      };
      try {
        const response = await inner.recognize({ ...request, onUsage: saveUsage });
        if (!observed && response.usage) await saveUsage(response.usage);
        await pool.query(`UPDATE model_usage_attempt SET outcome = $2, finished_at = now() WHERE attempt_id = $1`, [request.attemptId, request.signal.aborted ? 'late' : 'ok']);
        return response;
      } catch (error) {
        const timeout = request.signal.aborted || error instanceof ModelCallAborted || error instanceof ModelDeadlineExceeded;
        await pool.query(`UPDATE model_usage_attempt SET outcome = $2, finished_at = now() WHERE attempt_id = $1`, [request.attemptId, timeout ? 'timeout' : 'failed']);
        throw error;
      }
    },
  };
}
