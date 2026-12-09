import { headers } from 'next/headers';
import { loadWebConfig } from '../../env';
import { SettingsAuth } from './settings-auth';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const config = loadWebConfig();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return <SettingsAuth botDeepLink={`https://t.me/${config.telegramBotUsername}`} nonce={nonce} />;
}
