'use client';

import { useEffect, useRef, useState } from 'react';
import { readInstallContext, registerPublicWorker, reloadForWorkerUpdate, watchWorkerUpdate, type InstallObservation, type InstallPromptEvent } from './install-controller';

const buttonStyle = { minHeight: 44, padding: '10px 16px', borderRadius: 16, border: '1px solid #736956', background: '#252722', color: '#fff', font: 'inherit', cursor: 'pointer' } as const;

/** Optional compact settings section. `busy` must cover in-flight capture/auth. */
export function PwaInstallPanel({ busy = false }: { busy?: boolean }) {
  const [context, setContext] = useState<InstallObservation | null>(null);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [notice, setNotice] = useState('');
  const [update, setUpdate] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const stopReload = useRef<() => void>(() => undefined);

  useEffect(() => {
    let alive = true;
    let stopWatch: () => void = () => undefined;
    const refresh = () => { if (alive) setContext(readInstallContext()); };
    const onPrompt = (event: Event) => {
      const candidate = event as Partial<InstallPromptEvent>;
      if (typeof candidate.prompt !== 'function' || !candidate.userChoice) return;
      event.preventDefault();
      setPrompt(candidate as InstallPromptEvent);
    };
    const installed = () => { setPrompt(null); refresh(); };
    refresh();
    const display = window.matchMedia('(display-mode: standalone)');
    display.addEventListener('change', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', installed);
    void registerPublicWorker().then((result) => {
      if (!alive || !result) return;
      registration.current = result;
      stopWatch = watchWorkerUpdate(result, () => { if (alive) setUpdate(true); });
    }).catch(() => { if (alive) setNotice('Установка сейчас недоступна. Можно продолжать в браузере.'); });
    return () => {
      alive = false;
      display.removeEventListener('change', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', installed);
      stopWatch(); stopReload.current();
    };
  }, []);

  const install = async () => {
    if (!prompt || busy) return;
    const event = prompt;
    setPrompt(null);
    try {
      await event.prompt();
      const result = await event.userChoice;
      setNotice(result.outcome === 'accepted' ? 'После установки откройте «Тарелку» с главного экрана.' : 'Можно продолжать в браузере и установить позже.');
      setContext(readInstallContext());
    } catch { setNotice('Можно продолжать в браузере и установить через его меню.'); }
  };

  return (
    <section aria-label="Установка приложения" style={{ padding: '16px 0', color: '#252722' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>Тарелка на главном экране</h2>
      {context?.standalone ? <p style={{ margin: 0 }}>Открыто как приложение.</p>
        : context?.telegram ? <p style={{ margin: 0 }}>Откройте сайт во внешнем браузере через меню Telegram, затем добавьте на главный экран.</p>
          : context?.ios ? <p style={{ margin: 0 }}>В Safari нажмите «Поделиться» → «На экран Домой». Если есть переключатель «Открывать как веб-приложение», включите его. Затем откройте значок «Тарелки».</p>
            : prompt ? <button type="button" style={buttonStyle} onClick={() => void install()} disabled={busy}>Добавить на главный экран</button>
              : <p style={{ margin: 0 }}>В меню браузера выберите «Установить приложение» или «На главный экран», если такой пункт доступен.</p>}
      <p style={{ margin: '8px 0 0', fontSize: 14, color: '#665f52' }}>Без регистрации. Напоминания включаются отдельно по вашему выбору.</p>
      {notice && <p role="status" style={{ margin: '8px 0 0', fontSize: 14 }}>{notice}</p>}
      {update && <div style={{ marginTop: 12 }}>
        <p style={{ margin: '0 0 8px', fontSize: 14 }}>Доступно обновление. Сначала завершите съёмку и вход.</p>
        <button type="button" style={buttonStyle} disabled={busy} onClick={() => { if (!busy && registration.current) stopReload.current = reloadForWorkerUpdate(registration.current); }}>Обновить приложение</button>
      </div>}
    </section>
  );
}
