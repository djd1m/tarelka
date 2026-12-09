'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { completeTelegramBrowserLogin, isTelegramMiniApp, prepareTelegramLogin, type TelegramChallenge } from '../auth/telegram-browser';

export function TelegramLoginButton({ botDeepLink, nonce }: { readonly botDeepLink: string; readonly nonce?: string }) {
  const [miniApp, setMiniApp] = useState<boolean | null>(null);
  const [challenge, setChallenge] = useState<TelegramChallenge | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const completion = useRef<AbortController | null>(null);
  useEffect(() => () => { generation.current++; completion.current?.abort(); }, []);
  useEffect(() => {
    setMiniApp(isTelegramMiniApp(window.Telegram?.WebApp));
    setLoaded(window.Telegram?.Login !== undefined);
  }, []);
  const prepare = useCallback(async (signal?: AbortSignal) => {
    setChallenge(null);
    try { const next = await prepareTelegramLogin(signal); if (!signal?.aborted) setChallenge(next); }
    catch { if (!signal?.aborted) setError('Не удалось подготовить вход. Обновите попытку или воспользуйтесь входом по почте.'); }
  }, []);
  useEffect(() => {
    if (miniApp !== false) return;
    const controller = new AbortController(); void prepare(controller.signal);
    return () => controller.abort();
  }, [miniApp, prepare]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => { generation.current++; setWaiting(false); setError('Подтверждение Telegram не получено. Разрешите всплывающие окна и начните вход заново.'); void prepare(); }, 120000);
    return () => clearTimeout(timer);
  }, [waiting, prepare]);
  const login = (): void => {
    if (!challenge || !window.Telegram?.Login || waiting) return;
    if (Date.parse(challenge.expires_at) <= Date.now()) { setError('Попытка устарела. Нажмите «Войти через Telegram» ещё раз после обновления.'); void prepare(); return; }
    setError(null); setWaiting(true);
    const attempt = ++generation.current;
    try {
      // Open the popup in the click itself: fetching the challenge here loses user activation.
      const call = window.Telegram.Login.auth({ bot_id: challenge.client_id, lang: 'ru' }, (result) => {
        if (attempt !== generation.current) return;
        const controller = new AbortController();
        completion.current = controller;
        void completeTelegramBrowserLogin(result, challenge.nonce, controller.signal).then((success) => {
          if (attempt !== generation.current) return;
          if (success) window.location.assign('/');
          else { setWaiting(false); setError('Вход не подтверждён. Разрешите вход в окне Telegram и попробуйте ещё раз.'); void prepare(); }
        }).catch(() => { if (attempt !== generation.current) return; setWaiting(false); setError('Не удалось завершить вход. Проверьте соединение и попробуйте ещё раз.'); void prepare(); });
      });
      void Promise.resolve(call).catch(() => { setWaiting(false); setError('Окно Telegram не открылось. Разрешите всплывающие окна и попробуйте ещё раз.'); });
    } catch { setWaiting(false); setError('Не удалось открыть Telegram. Попробуйте ещё раз.'); }
  };
  if (miniApp === true) return null;
  return <div>
    <Script src="https://telegram.org/js/telegram-widget.js?22" nonce={nonce} strategy="afterInteractive" onReady={() => setLoaded(true)} onError={() => setError('Не удалось загрузить вход Telegram. Проверьте соединение.')} />
    <button className="btn btn--accent btn--wide" type="button" disabled={!loaded || !challenge || waiting} onClick={login}>{waiting ? 'Подтвердите вход в Telegram…' : 'Войти через Telegram'}</button>
    {waiting ? <button className="btn btn--ghost btn--wide" type="button" onClick={() => { generation.current++; setWaiting(false); setError(null); void prepare(); }}>Отменить и попробовать ещё раз</button> : null}
    {error ? <><p role="alert">{error}</p><button className="btn btn--ghost btn--wide" type="button" onClick={() => { if (!loaded) { window.location.reload(); return; } generation.current++; setError(null); setWaiting(false); void prepare(); }}>Обновить попытку входа</button></> : null}
    <p className="muted"><a href={botDeepLink} rel="noreferrer">Открыть бота в Telegram</a></p>
  </div>;
}
