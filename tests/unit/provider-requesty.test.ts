import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequestyModelProvider } from '../../apps/recognizer/src/provider/requesty.js';
import { ProviderUnavailableError } from '../../apps/recognizer/src/provider/openrouter.js';
import type { ImageFetcher } from '../../apps/recognizer/src/provider/live.js';
import {
  MODEL_RESPONSE_SCHEMA,
  ModelCallAborted,
  ModelDeadlineExceeded,
  ModelSchemaViolationError,
  type ModelRequest,
} from '../../apps/recognizer/src/provider/types.js';

const API_KEY = 'requesty-test-secret-must-not-leak';
const BASE64 = 'bm9ybWFsaXplZC1qcGVn';
const images: ImageFetcher = { fetchBase64: async () => ({ base64: BASE64, mime: 'image/jpeg' }) };
const payload = {
  items: [{ label_ru: 'гречка', mass_g: 150, candidates: ['170686'] }],
  confidence: 0.9,
  model_estimate_kcal: 200,
};
const request = (overrides: Partial<ModelRequest> = {}): ModelRequest => ({
  scanId: 'private-scan-id',
  imageKey: 'private-bucket/normalized.jpg',
  model: 'haiku-4.5',
  schema: MODEL_RESPONSE_SCHEMA,
  deadlineMs: 30_000,
  signal: new AbortController().signal,
  ...overrides,
});
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
const completion = (content = JSON.stringify(payload)) => ({ choices: [{ message: { content } }] });
function pendingFetch(_url: string, init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init.signal as AbortSignal;
    if (signal.aborted) reject(new Error('aborted'));
    else signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Requesty OpenAI-compatible provider', () => {
  it.each(['length', 'content_filter', 'tool_calls', null])('rejects incomplete or blocked completions even when their JSON is valid: %s', async (finishReason) => {
    const http = vi.fn(async () => jsonResponse({ choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(payload) } }] }));
    vi.stubGlobal('fetch', http);
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toMatchObject({
      name: 'ModelSchemaViolationError', field: 'choices[0].finish_reason',
    });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('rejects an explicit refusal without retrying a valid-looking JSON payload', async () => {
    const http = vi.fn(async () => jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload), refusal: 'Cannot process this image' } }] }));
    vi.stubGlobal('fetch', http);
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toMatchObject({
      name: 'ModelSchemaViolationError', field: 'choices[0].message.refusal',
    });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('accepts a completed response with stop and no refusal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload), refusal: null } }] })));
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).resolves.toMatchObject({ confidence: 0.9 });
  });

  it('accepts the canonical base with a trailing slash and appends the chat endpoint once', async () => {
    const http = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse(completion()));
    vi.stubGlobal('fetch', http);
    await createRequestyModelProvider(API_KEY, images, 'https://router.requesty.ai/v1/').recognize(request());
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]![0]).toBe('https://router.requesty.ai/v1/chat/completions');
  });

  it.each([
    'http://router.requesty.ai/v1',
    'https://example.invalid/v1',
    'https://router.requesty.ai.evil.invalid/v1',
    'https://router.requesty.ai@evil.invalid/v1',
    'https://user:password@router.requesty.ai/v1',
    'https://router.requesty.ai:8443/v1',
    'https://router.requesty.ai/v2',
    'https://router.requesty.ai/v1/chat/completions',
    'https://router.requesty.ai/v1?key=private',
    'https://router.requesty.ai/v1#private',
    ' https://router.requesty.ai/v1',
    '',
  ])('rejects a noncanonical base before loading an image or sending the key: %s', (baseUrl) => {
    const http = vi.fn();
    const imageFetcher = vi.fn(images.fetchBase64);
    vi.stubGlobal('fetch', http);
    expect(() => createRequestyModelProvider(API_KEY, { fetchBase64: imageFetcher }, baseUrl)).toThrow('REQUESTY_BASE_URL');
    expect(http).not.toHaveBeenCalled();
    expect(imageFetcher).not.toHaveBeenCalled();
  });

  it.each([
    ['haiku-4.5', 'google/gemini-3.5-flash-lite'],
    ['sonnet-5', 'vertex/gemini-3.8-flash'],
  ] as const)('maps role %s to the explicitly selected carrier without hidden escalation', async (role, carrier) => {
    const http = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse(completion()));
    vi.stubGlobal('fetch', http);
    const imageFetcher = vi.fn(images.fetchBase64);
    const provider = createRequestyModelProvider(API_KEY, { fetchBase64: imageFetcher });
    const result = await provider.recognize(request({ model: role }));
    expect(provider.kind).toBe('requesty');
    expect(result).toEqual({ model: role, items: [{ labelRu: 'гречка', massG: 150, candidates: ['170686'] }], confidence: 0.9, modelEstimateKcal: 200, usage: { modelName: carrier, inputTokens: null, outputTokens: null, costUsd: null } });
    expect(imageFetcher).toHaveBeenCalledExactlyOnceWith('private-bucket/normalized.jpg');
    expect(http).toHaveBeenCalledTimes(1);
    const [url, init] = http.mock.calls[0]!;
    expect(url).toBe('https://router.requesty.ai/v1/chat/completions');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } });
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe(carrier);
    expect(body.max_tokens).toBe(4096);
    expect(body.reasoning_effort).toBe('low');
    expect(body.messages).toEqual([{ role: 'user', content: [
      { type: 'text', text: expect.stringContaining('ингредиенты и массу порции') },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${BASE64}` } },
    ] }]);
    expect(body.response_format).toMatchObject({
      type: 'json_schema', json_schema: {
        name: MODEL_RESPONSE_SCHEMA.name, strict: true,
        schema: { required: ['items', 'confidence', 'model_estimate_kcal'], additionalProperties: false },
      },
    });
    expect(body.response_format.json_schema.schema.properties.items.maxItems).toBe(12);
    expect(body.response_format.json_schema.schema.properties.items.items.properties.candidates.maxItems).toBe(3);
    expect(Object.keys(body.response_format.json_schema.schema.properties)).toEqual([...MODEL_RESPONSE_SCHEMA.fields]);
    expect(init.body).not.toContain('private-scan-id');
    expect(init.body).not.toContain('private-bucket');
    expect(init.body).not.toContain(API_KEY);
    expect(body).not.toHaveProperty('requesty'); // no fallback/routing policy behind the two explicit roles
    expect(body).not.toHaveProperty('user');
  });

  it.each([401, 403, 429, 500, 502, 503])('HTTP %i is unavailable and makes exactly one paid attempt', async (status) => {
    const http = vi.fn(async () => jsonResponse({ error: { message: API_KEY } }, status));
    vi.stubGlobal('fetch', http);
    const error = await createRequestyModelProvider(API_KEY, images).recognize(request()).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(String(error)).not.toContain(API_KEY);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('HTTP 400 remains a schema violation and is not retried', async () => {
    const http = vi.fn(async () => jsonResponse({ error: API_KEY }, 400));
    vi.stubGlobal('fetch', http);
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toBeInstanceOf(ModelSchemaViolationError);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('200 with upstream error is unavailable without exposing echoed key or image', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { message: `${API_KEY}:${BASE64}` } })));
    const error = await createRequestyModelProvider(API_KEY, images).recognize(request()).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(String(error)).not.toContain(API_KEY);
    expect(String(error)).not.toContain(BASE64);
  });

  it('network errors are sanitised, do not become schema errors and are not retried', async () => {
    const http = vi.fn(async () => { throw new Error(`network diagnostic ${API_KEY}:${BASE64}`); });
    vi.stubGlobal('fetch', http);
    const error = await createRequestyModelProvider(API_KEY, images).recognize(request()).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(String(error)).not.toContain(API_KEY);
    expect(String(error)).not.toContain(BASE64);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { choices: [] }, { choices: [{ message: null }] }])('malformed response envelope is unavailable: %j', async (body) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(body)));
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it('invalid outer JSON is unavailable, truncated model JSON is a schema failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{not json', { status: 200 })));
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toBeInstanceOf(ProviderUnavailableError);
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(completion('{"items":['))));
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request())).rejects.toBeInstanceOf(ModelSchemaViolationError);
  });

  it('invalid nested recognition data preserves the field path', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(completion(JSON.stringify({ ...payload, items: [{ label_ru: 'гречка', mass_g: '150', candidates: [] }] })))));
    const error = await createRequestyModelProvider(API_KEY, images).recognize(request()).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ModelSchemaViolationError);
    expect((error as ModelSchemaViolationError).field).toBe('items[0].mass_g');
  });

  it('already aborted or invalid deadlines do not load an image or touch the network', async () => {
    const imageFetcher = vi.fn(images.fetchBase64);
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    const provider = createRequestyModelProvider(API_KEY, { fetchBase64: imageFetcher });
    await expect(provider.recognize(request({ signal: AbortSignal.abort() }))).rejects.toBeInstanceOf(ModelCallAborted);
    for (const deadlineMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(provider.recognize(request({ deadlineMs }))).rejects.toBeInstanceOf(ModelDeadlineExceeded);
    }
    expect(imageFetcher).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  });

  it('deadline aborts an in-flight HTTP request, without retrying', async () => {
    const http = vi.fn(pendingFetch);
    vi.stubGlobal('fetch', http);
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request({ deadlineMs: 15 }))).rejects.toBeInstanceOf(ModelDeadlineExceeded);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]![1].signal?.aborted).toBe(true);
  });

  it('operation cancellation aborts the same HTTP request', async () => {
    const http = vi.fn(pendingFetch);
    vi.stubGlobal('fetch', http);
    const controller = new AbortController();
    const call = createRequestyModelProvider(API_KEY, images).recognize(request({ signal: controller.signal }));
    const assertion = expect(call).rejects.toBeInstanceOf(ModelCallAborted);
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1));
    controller.abort();
    await assertion;
    expect(http.mock.calls[0]![1].signal?.aborted).toBe(true);
  });

  it('deadline while loading the image prevents any later paid call', async () => {
    let release!: (image: Awaited<ReturnType<ImageFetcher['fetchBase64']>>) => void;
    const imageFetcher: ImageFetcher = { fetchBase64: () => new Promise((resolve) => { release = resolve; }) };
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    await expect(createRequestyModelProvider(API_KEY, imageFetcher).recognize(request({ deadlineMs: 15 }))).rejects.toBeInstanceOf(ModelDeadlineExceeded);
    release({ base64: BASE64, mime: 'image/jpeg' });
    await Promise.resolve();
    expect(http).not.toHaveBeenCalled();
  });

  it('cancellation while loading an image prevents a paid call', async () => {
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    const controller = new AbortController();
    const waiting: ImageFetcher = { fetchBase64: () => new Promise(() => undefined) };
    const call = createRequestyModelProvider(API_KEY, waiting).recognize(request({ signal: controller.signal }));
    const assertion = expect(call).rejects.toBeInstanceOf(ModelCallAborted);
    controller.abort();
    await assertion;
    expect(http).not.toHaveBeenCalled();
  });

  it('deadline also bounds slow response-body reading', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: () => new Promise(() => undefined) })));
    await expect(createRequestyModelProvider(API_KEY, images).recognize(request({ deadlineMs: 15 }))).rejects.toBeInstanceOf(ModelDeadlineExceeded);
  });
});
