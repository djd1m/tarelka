'use client';

import { useEffect, useRef, useState } from 'react';
import type { PwaCurrentState } from '@n4/shared';
import { watchAccountRefresh } from '../auth/account-refresh';
import { readInstallContext } from './install-controller';
import { prepareReminderBrowser, saveReminderPreferences } from './reminder-browser';
import { prepareReminderUi, ReminderUiError, reminderUiMessage } from './reminder-request';
import { takeFreshCapture } from './smart-offer-capture';
import { activateSmartOffer, canSchedule, freshCaptureMs, planSmartOffer, smartContext, type SmartContext, type SmartOffer } from './smart-offer';
import styles from './smart-offer.module.css';

type Card = {
  context: SmartContext;
  offer: SmartOffer;
  saved?: PwaCurrentState;
};

function matches(saved: PwaCurrentState, offer: SmartOffer) {
  const meal = saved.preferences?.[offer.category];
  return saved.state === 'active' && meal?.enabled && meal.mode === offer.meal.mode &&
    meal.time === offer.meal.time && meal.once_at === offer.meal.once_at;
}

function SymbolIcon({ name }: { name: 'clock' | 'done' | 'bell' | 'calendar' }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'clock' && <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
    {name === 'done' && <path d="m5 12 4 4 10-10" />}
    {name === 'bell' && <path d="M6 9a6 6 0 0 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8Zm4 11a2.5 2.5 0 0 0 4 0" />}
    {name === 'calendar' && <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 2 4-4" /></>}
  </svg>;
}

/** Mount without a scan on the camera. A matching one-time marker gates result offers. */
export function SmartReminderOffer({ scanId }: { scanId?: string }) {
  const [card, setCard] = useState<Card | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const capture = useRef<Promise<number | null> | null>(null);
  const capturedAt = useRef<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false), closed = useRef(false);

  useEffect(() => {
    // Clear the one-use marker on unsupported devices as well.
    if (scanId) capture.current ??= takeFreshCapture(scanId);
    const device = readInstallContext();
    if (!device.secure || !device.serviceWorker || device.telegram || (device.ios && !device.standalone) ||
      typeof Notification === 'undefined' || typeof PushManager === 'undefined' || Notification.permission === 'denied') return;
    const invalidate = () => {
      controller.current?.abort();
      if (scanId) closed.current = true;
      running.current = false;
      setCard(null); setPending(false); setEdit(null); setNotice('');
    };
    const refresh = async () => {
      if (running.current || closed.current) return;
      controller.current?.abort();
      const request = new AbortController();
      controller.current = request;
      try {
        const at = await capture.current;
        if (request.signal.aborted || (scanId && at === null)) return;
        capturedAt.current = at;
        const prepared = await prepareReminderUi(request.signal, fetch, false);
        if (request.signal.aborted) return;
        const browser = prepared.available || prepared.needsBrowser ? await prepareReminderBrowser() : null;
        if (request.signal.aborted) return;
        const context = browser && smartContext(prepared, browser);
        if (!context) { setCard(null); return; }
        const current = prepared.available ? prepared.current : null;
        const offer = planSmartOffer(context.preferences, current, at);
        setCard(previous => {
          if (previous?.saved && current?.generation === previous.saved.generation &&
            current.preference_version === previous.saved.preference_version && matches(current, previous.offer)) return previous;
          return offer ? { offer, context } : null;
        });
      } catch {
        if (!request.signal.aborted) setCard(null);
      }
    };
    void refresh();
    const stop = watchAccountRefresh(refresh, invalidate);
    return () => { controller.current?.abort(); stop(); };
  }, [scanId]);

  useEffect(() => {
    if (!card) return;
    const deadline = card.saved ? card.offer.meal.once_at && Date.parse(card.offer.meal.once_at)
      : capturedAt.current === null ? null : capturedAt.current + freshCaptureMs;
    if (!deadline) return;
    const timer = setTimeout(() => { if (!running.current) setCard(null); }, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [card]);

  const dismiss = (message = '') => {
    closed.current = true;
    setCard(null);
    setNotice(message);
  };

  if (!card) return notice ? <div className={scanId ? styles.card : styles.timer} role="status">{notice}</div> : null;

  const { context, offer, saved } = card;
  const timer = offer.kind === 'cook', repeat = offer.kind === 'weekdays';
  const time = edit ?? offer.meal.time;
  const invalid = !canSchedule(time, context.preferences);
  const action = async () => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || running.current || invalid) return;
    running.current = true;
    setPending(true);
    try {
      if (saved && saved.preferences) {
        const restored = await saveReminderPreferences(saved, {
          ...saved.preferences, [offer.category]: context.preferences[offer.category],
        }, signal);
        if (signal.aborted) return;
        if (restored.preferences?.[offer.category].enabled !== false) throw new ReminderUiError(502, 'invalid_response');
        dismiss(timer ? 'Таймер отменён' : 'Напоминание отменено');
        return;
      }
      const next = planSmartOffer(context.preferences, context.prepared.available ? context.prepared.current : null, capturedAt.current);
      if (!next || next.category !== offer.category || next.kind !== offer.kind) { dismiss(); return; }
      if (edit !== null) next.meal = { ...next.meal, time: edit };
      const result = await activateSmartOffer(context, next, signal);
      if (signal.aborted) return;
      if (!matches(result, next)) throw new ReminderUiError(502, 'invalid_response');
      setEdit(null); setCard({ context, offer: next, saved: result });
    } catch (error) {
      if (!signal.aborted) dismiss(reminderUiMessage(error));
    } finally {
      if (!signal.aborted) { running.current = false; setPending(false); }
    }
  };

  if (timer) return <div className={styles.timer} aria-busy={pending}>
    {saved && <span role="status">Напомнить в {time}</span>}
    <button type="button" disabled={pending} onClick={action}>
      {!saved && <SymbolIcon name="clock" />}
      {pending ? 'Сохраняем…' : saved ? 'Отменить таймер' : 'Готовлю · через 15 мин'}
    </button>
  </div>;

  const meal = offer.category === 'lunch' ? 'обедом' : 'ужином';
  const title = repeat
    ? saved ? 'По будням в ' + time : 'Повторять по будням в ' + offer.meal.time + '?'
    : saved ? 'Завтра в ' + time : 'Напомнить завтра в ' + time + '?';
  return <aside className={styles.card} aria-label="Напоминание о еде" aria-busy={pending}>
    <div className={styles.heading}>
      <span className={styles.badge}><SymbolIcon name={saved ? 'done' : repeat ? 'calendar' : 'bell'} /></span>
      <h2 aria-live="polite">{title}</h2>
    </div>
    <p>{repeat ? 'Только перед ' + meal + ' и только если ещё нет фото.'
      : 'Один раз, перед ' + meal + '. Если уже будет фото, напоминание пропустим.'}</p>
    {saved ? <div className={styles.actions}>
      <button type="button" disabled={pending} className={styles.secondary} onClick={action}>Отменить напоминание</button>
      {repeat && <a href="/settings">Настройки</a>}
    </div> : <>
      {edit !== null && <label className={styles.edit}>{offer.category === 'lunch' ? 'Обед' : 'Ужин'}
        <input type="time" value={edit} required disabled={pending} onChange={event => setEdit(event.target.value)} />
      </label>}
      {invalid && <p role="alert">Выберите время вне тихих часов с {context.preferences.quiet.start} до {context.preferences.quiet.end}.</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={pending || invalid} onClick={action}>
          {pending ? 'Сохраняем…' : repeat ? 'По будням' : 'Напомнить'}
        </button>
        <button type="button" disabled={pending} onClick={() => edit !== null ? setEdit(null) : dismiss()}>
          {edit !== null ? 'Отмена' : repeat ? 'Нет, спасибо' : 'Не сейчас'}
        </button>
      </div>
      {repeat && edit === null && <button type="button" disabled={pending} onClick={() => setEdit(time)}>
        <SymbolIcon name="clock" />Изменить время
      </button>}
    </>}
  </aside>;
}
