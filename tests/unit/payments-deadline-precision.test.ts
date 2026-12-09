import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { requestPaymentJson } from '../../apps/api/src/payments/transport.js';

describe('monotonic payment deadline precision', () => {
  it('a fractional monotonic reading cannot reject an otherwise valid default GET budget', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(3192.6923076923076);
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
    try {
      await expect(requestPaymentJson({ path: '/payments/2f3a1b4c-5d6e-4f70-8901-23456789abcd', authorization: 'synthetic-only', fetchImpl })).resolves.toEqual({ ok: true });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally { now.mockRestore(); }
  });
});
