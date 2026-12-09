// Экран настроек (FR-consent-and-telegram-auth-13): вход по почте, вход через Telegram и раздел
// «удалить мои данные». Дневник дня — другая фича, здесь не реализуется.
//
// СЕРВЕРНЫЙ компонент — по тому же приёму, что `/pro` (`pro/page.tsx`): имя бота приходит из
// окружения сервиса `web` (`apps/web/env.ts`), а не из литерала в разметке. Зашитое имя
// `tarelka_bot` вело кнопку входа на ЧУЖОГО бота, пока владелец не сверил токен с BotFather
// 16.09.2026; настоящий бот проекта называется иначе. Имя, которого нет, валит рендер страницы,
// а не подставляется «наверное, тем самым» (`silent-fallbacks.md`).

import { loadWebConfig } from '../../env';
import { SettingsAuth } from './settings-auth';
import { DeleteDataScreen } from './delete-data';
import { headers } from 'next/headers';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const config = loadWebConfig();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  // Mini App uses TelegramAutoLogin; ordinary browsers use the explicit Widget button.
  return (
    <main className="page">
      <nav className="legal-page__navigation" aria-label="разделы">
        <a href="/">Распознать еду</a>
        <a href="/diary">Дневник</a>
      </nav>
      <h1>Настройки</h1>
      <div className="settings__section">
        <a className="btn btn--primary btn--wide" href="/pro">Подписка</a>
        <p className="muted">Бесплатный лимит и условия Pro.</p>
      </div>
      {/* OWN-012: PWA — первый приоритет: вход по почте — основной, Telegram — вторая очередь. */}
      <SettingsAuth botDeepLink={`https://t.me/${config.telegramBotUsername}`} nonce={nonce} />
      <div className="settings__section">
        <a className="btn btn--ghost btn--wide" href="/cabinet">
          Кабинет партнёра и владельца
        </a>
      </div>
      <DeleteDataScreen />
    </main>
  );
}
