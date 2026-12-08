// Общий OpenAI-совместимый протокол OpenRouter и Requesty. Выбор носителей ролей
// остаётся в отдельных адаптерах; JSON-схема, разбор и единый дедлайн разделяются.
// Один fetch на recognize: клиентских повторов и скрытой эскалации здесь нет.

import {
  MODEL_IDS,
  MODEL_RESPONSE_SCHEMA,
  ModelCallAborted,
  ModelDeadlineExceeded,
  ModelSchemaViolationError,
  type ModelId,
  type ModelProvider,
  type ModelRequest,
  type ModelResponse,
} from './types.js';
import type { ImageFetcher } from './live.js';
import { parseProviderUsage } from './usage.js';

// Строгая JSON-схема (structured outputs, `response_format: json_schema`, `strict: true`).
// Форма — производная от `MODEL_RESPONSE_SCHEMA` (`types.ts`), сверка ниже, ровно как в
// `live.ts` сверяет свою `RESPONSE_SCHEMA` с тем же объявлением: два независимых
// объявления схемы обошли бы страж ADR-001, читающий только одно место.
const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        properties: {
          label_ru: { type: 'string' },
          mass_g: { type: 'number' },
          candidates: { type: 'array', maxItems: 3, items: { type: 'string' } },
        },
        required: ['label_ru', 'mass_g', 'candidates'],
        additionalProperties: false,
      },
    },
    confidence: { type: 'number' },
    model_estimate_kcal: { type: 'number' },
  },
  required: ['items', 'confidence', 'model_estimate_kcal'],
  additionalProperties: false,
} as const;

// Ключи схемы НЕ объявляются вторым списком: они СВЕРЯЮТСЯ с единственным объявлением
// `MODEL_RESPONSE_SCHEMA` при загрузке модуля (та же форма, что у `live.ts`).
{
  const declared = Object.keys(RESPONSE_JSON_SCHEMA.properties);
  const canonical = [...MODEL_RESPONSE_SCHEMA.fields];
  if (declared.length !== canonical.length || declared.some((field, index) => field !== canonical[index])) {
    throw new Error(
      `схема ответа расходится с MODEL_RESPONSE_SCHEMA: здесь ${declared.join()}, в types.ts ${canonical.join()}`,
    );
  }
}

export class ProviderUnavailableError extends Error {
  // Транспорт и upstream error могут содержать ключ или фотографию. Не пересылаем их
  // сообщения/тела в ошибку, которую worker записывает в журнал.
  constructor(_cause: unknown) {
    super('провайдер недоступен');
    this.name = 'ProviderUnavailableError';
  }
}

interface ParsedResponseBody {
  readonly items: ReadonlyArray<{ readonly label_ru: string; readonly mass_g: number; readonly candidates: readonly string[] }>;
  readonly confidence: number;
  readonly model_estimate_kcal: number;
}

/**
 * Разбор из `unknown` через ЯВНЫЕ проверки, а не приведение типом (RV-scan-pipeline-08,
 * та же граница, что в `live.ts`): нарушение схемы бросает `ModelSchemaViolationError` с
 * именем поля, а не роняет процесс необработанным `TypeError` дальше по стеку.
 */
function parseRecognitionPayload(value: unknown): ParsedResponseBody {
  if (typeof value !== 'object' || value === null) throw new ModelSchemaViolationError('root');
  const record = value as Record<string, unknown>;

  if (!Array.isArray(record.items)) throw new ModelSchemaViolationError('items');
  const items = record.items.map((rawItem, index): ParsedResponseBody['items'][number] => {
    if (typeof rawItem !== 'object' || rawItem === null) throw new ModelSchemaViolationError(`items[${index}]`);
    const item = rawItem as Record<string, unknown>;
    if (typeof item.label_ru !== 'string') throw new ModelSchemaViolationError(`items[${index}].label_ru`);
    if (typeof item.mass_g !== 'number') throw new ModelSchemaViolationError(`items[${index}].mass_g`);
    if (!Array.isArray(item.candidates) || !item.candidates.every((c): c is string => typeof c === 'string')) {
      throw new ModelSchemaViolationError(`items[${index}].candidates`);
    }
    return { label_ru: item.label_ru, mass_g: item.mass_g, candidates: item.candidates };
  });

  if (typeof record.confidence !== 'number') throw new ModelSchemaViolationError('confidence');
  if (typeof record.model_estimate_kcal !== 'number') throw new ModelSchemaViolationError('model_estimate_kcal');

  return { items, confidence: record.confidence, model_estimate_kcal: record.model_estimate_kcal };
}

/**
 * Тело ответа OpenRouter разбирается ЦЕЛИКОМ явными проверками, ПРЕЖДЕ чем добраться до
 * `parseRecognitionPayload`: `200 OK` может нести `error` ВМЕСТО `choices` — это НЕ успех,
 * а недоступность провайдера, и её нельзя перепутать с «структура ответа не распознана»
 * (та же граница RV-scan-pipeline-08, что у нарушения схемы).
 */
function extractContent(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    throw new ProviderUnavailableError(new Error('ответ провайдера не является объектом'));
  }
  const record = body as Record<string, unknown>;

  // Тело `200 OK` c `error` вместо `choices` — задокументированное поведение OpenRouter,
  // а не пограничный случай: провайдер сообщает отказ ВНУТРИ успешного HTTP-статуса.
  if ('error' in record) {
    throw new ProviderUnavailableError(new Error('провайдер вернул error в теле 200'));
  }

  if (!Array.isArray(record.choices) || record.choices.length === 0) {
    throw new ProviderUnavailableError(new Error('в ответе провайдера нет choices'));
  }
  const first = record.choices[0];
  if (typeof first !== 'object' || first === null) {
    throw new ProviderUnavailableError(new Error('choices[0] не является объектом'));
  }
  const choice = first as Record<string, unknown>;
  if ('finish_reason' in choice && choice.finish_reason !== 'stop') {
    throw new ModelSchemaViolationError('choices[0].finish_reason');
  }
  const message = choice.message;
  if (typeof message !== 'object' || message === null) {
    throw new ProviderUnavailableError(new Error('choices[0].message отсутствует'));
  }
  const messageRecord = message as Record<string, unknown>;
  if (messageRecord.refusal !== undefined && messageRecord.refusal !== null && messageRecord.refusal !== '') {
    throw new ModelSchemaViolationError('choices[0].message.refusal');
  }
  const content = messageRecord.content;
  if (typeof content !== 'string') throw new ModelSchemaViolationError('choices[0].message.content');
  return content;
}

interface CompatibleProviderOptions {
  readonly kind: ModelProvider['kind'];
  readonly endpoint: string;
  readonly models: Readonly<Record<ModelId, string>>;
  readonly maxTokens?: number;
  readonly reasoningEffort?: 'low';
}

/** Отмена охватывает загрузку картинки, HTTP-запрос и чтение ответа одним бюджетом. */
function combineDeadlineWithSignal(signal: AbortSignal, deadlineMs: number) {
  let expired = false;
  const controller = new AbortController();
  const cancel = (): void => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, deadlineMs);
  return {
    signal: controller.signal,
    deadlineFired: () => expired,
    cleanup: () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    },
  };
}

/** ImageFetcher не принимает signal; прекращаем ожидание и не начинаем платный вызов. */
function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void operation.catch(() => undefined);
    return Promise.reject(new ModelCallAborted());
  }
  return new Promise<T>((resolve, reject) => {
    const cancel = (): void => reject(new ModelCallAborted());
    signal.addEventListener('abort', cancel, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener('abort', cancel);
        if (signal.aborted) reject(new ModelCallAborted());
        else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', cancel);
        reject(error);
      },
    );
  });
}

export function createOpenAICompatibleModelProvider(
  apiKey: string,
  images: ImageFetcher,
  options: CompatibleProviderOptions,
): ModelProvider {
  const mapped = Object.keys(options.models).sort();
  const canonical = [...MODEL_IDS].sort();
  if (mapped.length !== canonical.length || mapped.some((role, index) => role !== canonical[index])) {
    throw new Error('отображение моделей расходится с MODEL_IDS');
  }
  return {
    kind: options.kind,
    async recognize(request: ModelRequest): Promise<ModelResponse> {
      if (request.signal.aborted) throw new ModelCallAborted();
      if (!Number.isFinite(request.deadlineMs) || request.deadlineMs <= 0) throw new ModelDeadlineExceeded(request.deadlineMs);
      const timing = combineDeadlineWithSignal(request.signal, request.deadlineMs);
      try {
        const image = await abortable(images.fetchBase64(request.imageKey), timing.signal);
        const response = await abortable(fetch(options.endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          // Редирект — дополнительный сетевой вызов вне фиксированного endpoint.
          redirect: 'error',
          body: JSON.stringify({
            model: options.models[request.model],
            ...(options.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
            ...(options.reasoningEffort === undefined ? {} : { reasoning_effort: options.reasoningEffort }),
            messages: [{
              role: 'user',
              content: [
                { type: 'text', text: 'Определи ингредиенты и массу порции на фото. Не оценивай калорийность как результат — только как model_estimate_kcal.' },
                { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } },
              ],
            }],
            response_format: {
              type: 'json_schema',
              json_schema: { name: MODEL_RESPONSE_SCHEMA.name, strict: true, schema: RESPONSE_JSON_SCHEMA },
            },
          }),
          signal: timing.signal,
        }), timing.signal);
        if (response.status === 400) throw new ModelSchemaViolationError('провайдер отклонил запрос по схеме: HTTP 400');
        if (!response.ok) throw new ProviderUnavailableError(new Error(`HTTP ${response.status}`));
        const body: unknown = await abortable(response.json(), timing.signal);
        const usage = parseProviderUsage(body, options.models[request.model]);
        await request.onUsage?.(usage);
        const content = extractContent(body);
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(content);
        } catch {
          throw new ModelSchemaViolationError('choices[0].message.content: не JSON');
        }
        const parsed = parseRecognitionPayload(parsedJson);
        return {
          usage,
          model: request.model,
          items: parsed.items.map((item) => ({ labelRu: item.label_ru, massG: item.mass_g, candidates: item.candidates })),
          confidence: parsed.confidence,
          modelEstimateKcal: parsed.model_estimate_kcal,
        };
      } catch (error) {
        if (timing.deadlineFired()) throw new ModelDeadlineExceeded(request.deadlineMs);
        if (request.signal.aborted) throw new ModelCallAborted();
        if (error instanceof ModelSchemaViolationError || error instanceof ProviderUnavailableError) throw error;
        throw new ProviderUnavailableError(error);
      } finally {
        timing.cleanup();
      }
    },
  };
}
