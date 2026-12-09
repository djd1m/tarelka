'use client';

import { useState } from 'react';
import type { Me } from '../auth/auth-request';
import { EmailAuth } from './email-auth';
import { TelegramLoginButton } from './telegram-login-button';

/** Both login methods share the account status already fetched by EmailAuth. */
export function SettingsAuth({ botDeepLink, nonce }: { readonly botDeepLink: string; readonly nonce?: string }) {
  const [me, setMe] = useState<Me | null>(null);
  return <>
    <div className="settings__section"><EmailAuth onChange={setMe} /></div>
    {me?.authenticated ? <div className="settings__section">
      <a className="btn btn--primary btn--wide" href="/">Продолжить в приложении</a>
      <a className="btn btn--ghost btn--wide" href="/diary">Открыть дневник</a>
    </div> : me !== null ? <div className="settings__section">
      <TelegramLoginButton botDeepLink={botDeepLink} nonce={nonce} />
    </div> : null}
  </>;
}
