import type { ModelUsage } from './types.js';

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function tokens(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function parseProviderUsage(body: unknown, requestedModel: string, format: 'openai' | 'anthropic' = 'openai'): ModelUsage {
  const envelope = record(body);
  const usage = record(envelope.usage);
  const name = typeof envelope.model === 'string' ? envelope.model : requestedModel;
  const cost = usage.cost;
  return {
    modelName: /^[A-Za-z0-9._:/-]{1,200}$/.test(name) ? name : null,
    inputTokens: tokens(format === 'anthropic' ? usage.input_tokens : usage.prompt_tokens),
    outputTokens: tokens(format === 'anthropic' ? usage.output_tokens : usage.completion_tokens),
    costUsd: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 && cost <= 1_000_000 ? String(cost) : null,
  };
}
