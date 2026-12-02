// OpenRouter сохраняет прежний endpoint и носители ролей; протокол общий с Requesty.
import type { ImageFetcher } from './live.js';
import type { ModelProvider } from './types.js';
import { createOpenAICompatibleModelProvider } from './openai-compatible.js';

// Сохранён публичный импорт для существующих вызывающих и тестов.
export { ProviderUnavailableError } from './openai-compatible.js';

export function createOpenRouterModelProvider(apiKey: string, images: ImageFetcher): ModelProvider {
  return createOpenAICompatibleModelProvider(apiKey, images, {
    kind: 'openrouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    models: {
      'haiku-4.5': 'google/gemini-2.5-flash-lite',
      'sonnet-5': 'google/gemini-2.5-flash',
    },
  });
}
