import type { ImageFetcher } from './live.js';
import type { ModelProvider } from './types.js';
import { createOpenAICompatibleModelProvider } from './openai-compatible.js';

// Параметры подтверждены официальной документацией Requesty:
// https://docs.requesty.ai/api-reference/endpoint/chat-completions-create
// https://docs.requesty.ai/features/reasoning
// low преобразуется Vertex в бюджет 1024 токена; max_tokens оставляет место ответу.
// Конкретные модели задаёт запрос владельца, их доступность проверяется отдельно live smoke.
export function createRequestyModelProvider(
  apiKey: string,
  images: ImageFetcher,
  baseUrl = 'https://router.requesty.ai/v1',
): ModelProvider {
  // Запрещаем иной origin, userinfo, query и пути до передачи Bearer-ключа транспорту.
  if (baseUrl !== 'https://router.requesty.ai/v1' && baseUrl !== 'https://router.requesty.ai/v1/') {
    throw new Error('REQUESTY_BASE_URL должен быть https://router.requesty.ai/v1');
  }
  return createOpenAICompatibleModelProvider(apiKey, images, {
    kind: 'requesty',
    endpoint: `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    models: {
      'haiku-4.5': 'google/gemini-3.5-flash-lite',
      'sonnet-5': 'vertex/gemini-3.8-flash',
    },
    maxTokens: 4096,
    reasoningEffort: 'low',
  });
}
