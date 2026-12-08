import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseProviderUsage } from '../../apps/recognizer/src/provider/usage.js';
import { analyticsRange } from '../../apps/api/src/analytics/report.js';
import { createRequestyModelProvider } from '../../apps/recognizer/src/provider/requesty.js';
import { MODEL_RESPONSE_SCHEMA, type ModelUsage } from '../../apps/recognizer/src/provider/types.js';

afterEach(() => vi.unstubAllGlobals());
describe('content-free provider usage', () => {
  it('keeps measured zero, decimal cost and tokens; missing is null', () => {
    expect(parseProviderUsage({ model: 'google/test', usage: { prompt_tokens: 0, completion_tokens: 123, cost: 0.0000935 } }, 'fallback')).toEqual({ modelName: 'google/test', inputTokens: 0, outputTokens: 123, costUsd: '0.0000935' });
    expect(parseProviderUsage({}, 'google/test')).toEqual({ modelName: 'google/test', inputTokens: null, outputTokens: null, costUsd: null });
    expect(parseProviderUsage({ usage: { cost: 0 } }, 'test').costUsd).toBe('0');
  });
  it('invalid metadata cannot become fake usage or poison the food result', () => {
    for (const bad of [-1, 0.5, '100', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(parseProviderUsage({ usage: { prompt_tokens: bad } }, 'test').inputTokens).toBeNull();
    for (const bad of [-1, '0.02', NaN, Infinity, 1_000_001]) expect(parseProviderUsage({ usage: { cost: bad } }, 'test').costUsd).toBeNull();
    expect(parseProviderUsage({ usage: { input_tokens: 7, output_tokens: 9 } }, 'claude-test', 'anthropic').outputTokens).toBe(9);
  });
  it('captures billed usage before rejecting malformed generated JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 }, choices: [{ finish_reason: 'stop', message: { content: 'invalid JSON' } }] }))));
    const observed: ModelUsage[] = [];
    const provider = createRequestyModelProvider('test-key', { fetchBase64: async () => ({ mime: 'image/jpeg', base64: 'test' }) });
    await expect(provider.recognize({ scanId: 'test', imageKey: 'test.jpg', schema: MODEL_RESPONSE_SCHEMA, model: 'haiku-4.5', deadlineMs: 1000, signal: new AbortController().signal, onUsage: async (usage) => { observed.push(usage); } })).rejects.toThrow();
    expect(observed).toEqual([{ modelName: 'google/gemini-3.5-flash-lite', inputTokens: 100, outputTokens: 20, costUsd: '0.01' }]);
  });
});
describe('analytics date bounds', () => {
  it('uses Moscow date and rejects nonexistent, reversed and unbounded ranges', () => {
    expect(analyticsRange(undefined, undefined, new Date('2026-12-07T21:30:00Z'))?.through).toBe('2026-12-08');
    expect(analyticsRange('2026-02-31', '2026-03-01')).toBeNull();
    expect(analyticsRange('2026-12-09', '2026-12-08')).toBeNull();
    expect(analyticsRange('2026-01-01', '2026-12-08')).toBeNull();
    expect(analyticsRange('2026-12-08', '2026-12-08')).not.toBeNull();
  });
});
