import { loadSupportTelegramBotUrl } from '../../env';

export const dynamic = 'force-dynamic';

function emailFallback(status: 200 | 503): Response {
  const notice = status === 503
    ? 'Чат поддержки временно недоступен. Напишите нам по почте.'
    : 'Свяжитесь с поддержкой по почте.';
  return new Response(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Поддержка — Тарелка</title></head>
<body><main><h1>Поддержка</h1><p>${notice}</p><p><a href="mailto:vs.solod@yandex.ru">Написать в поддержку</a></p><p><a href="/">Вернуться в приложение</a></p></main></body></html>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Stable application URL: Telegram can later be replaced by the helpdesk here. */
export function GET(): Response {
  let target: string | undefined;
  try { target = loadSupportTelegramBotUrl(); }
  catch { return emailFallback(503); }
  if (!target) return emailFallback(200);
  return new Response(null, {
    status: 307,
    headers: { Location: target, 'Cache-Control': 'no-store' },
  });
}
