'use client';

import { useCallback, useEffect, useState } from 'react';
import { canGoForward, moscowDateString, shiftCalendarDate } from './diary-request';
import { readLocalConsentStatus, type LocalConsentStatus } from '../consent/local-status';
import { createDiaryDayLoader, type DiaryDayState } from './load-day';
import { PhotoCalendar } from './photo-calendar';
import { DiaryCaptureLink, DiaryIcon, DiaryMeals, DiarySummary } from './day-view';

const FIRST_DATE = '2020-01-01';

function dateCaption(date: string): { title: string; weekday: string } {
  // Календарная строка уже дана по Москве; полдень UTC сохраняет тот же день в Intl.
  const calendarDay = new Date(`${date}T12:00:00Z`);
  return {
    title: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }).format(calendarDay),
    weekday: new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'Europe/Moscow' }).format(calendarDay),
  };
}

export default function DiaryPage(): React.JSX.Element {
  const [date, setDate] = useState<string | null>(null);
  const [today, setToday] = useState('');
  const [state, setState] = useState<DiaryDayState>({ kind: 'loading' });
  const [consentHint, setConsentHint] = useState<LocalConsentStatus>('unknown');
  const [loader] = useState(() => createDiaryDayLoader());
  const load = useCallback((targetDate: string) => loader.load(targetDate, setState), [loader]);

  useEffect(() => {
    const today = moscowDateString(new Date());
    setDate(today);
    setToday(today);
    setConsentHint(readLocalConsentStatus());
    void load(today);
    return () => loader.cancel();
  }, [load, loader]);

  useEffect(() => {
    if (today === '') return;
    const refresh = (): void => setToday(moscowDateString(new Date()));
    const nextMidnight = new Date(`${today}T00:00:00+03:00`).getTime() + 86_400_000;
    const timer = window.setTimeout(refresh, Math.max(1, nextMidnight - Date.now() + 1));
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [today]);

  const goToDate = (nextDate: string): void => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || nextDate < FIRST_DATE || nextDate > moscowDateString(new Date())) return;
    const parsed = new Date(`${nextDate}T12:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== nextDate) return;
    setDate(nextDate);
    void load(nextDate);
  };
  const caption = date === null ? null : dateCaption(date);

  return <div className="diary-shell">
    <header className="diary-header">
      <a className="diary-brand" href="/" aria-label="Тарелка — распознать еду"><span className="diary-brand__plate" aria-hidden="true" />Тарелка</a>
      <a className="diary-secondary diary-header__settings" href="/settings" aria-label="Настройки"><DiaryIcon name="settings" /><span>Настройки</span></a>
    </header>
    <main className="diary-page" aria-label="экран дня">
      <div className="diary-heading"><p className="diary-eyebrow">Питание, которое вы видите</p><h1>Дневник</h1><p className="diary-subtitle">Ваши блюда и итог каждого дня.</p></div>
      {consentHint === 'declined' ? <div className="diary-notice" role="status"><p>Согласие на обработку данных о питании не дано — дневник не ведётся.</p><a className="diary-secondary" href="/consent">Дать согласие</a></div> : null}
      <div className="diary-content">
        <aside className="diary-day-pane" aria-label="Выбранный день и итог">
          <nav className="diary-date-controls" aria-label="Переключение даты">
            <button type="button" className="diary-secondary diary-icon-button" aria-label="Предыдущий день" disabled={date === null || date <= FIRST_DATE} onClick={() => date !== null && goToDate(shiftCalendarDate(date, -1))}><DiaryIcon name="left" /></button>
            <div className="diary-date-caption" aria-live="polite"><strong>{caption === null ? 'Загрузка даты…' : `${date === today ? 'Сегодня, ' : ''}${caption.title}`}</strong><span>{caption?.weekday ?? '…'}</span></div>
            <button type="button" className="diary-secondary diary-icon-button" aria-label="Следующий день" disabled={date === null || !canGoForward(date, today)} onClick={() => date !== null && goToDate(shiftCalendarDate(date, 1))}><DiaryIcon name="right" /></button>
          </nav>
          <div className="diary-calendar-bar">
            {date === null ? <button type="button" className="diary-calendar-field" disabled>Выбрать дату</button> : <PhotoCalendar selected={date} onSelect={goToDate} />}
            <button type="button" className="diary-secondary diary-today" disabled={date === null || date === today} onClick={() => goToDate(today)}>Сегодня</button>
          </div>
          {state.kind === 'ok' ? <DiarySummary day={state.day} /> : null}
        </aside>
        {state.kind === 'ok' ? <DiaryMeals day={state.day} /> : <section className="diary-state" aria-live="polite" aria-busy={state.kind === 'loading'}>
          {state.kind === 'loading' ? <p role="status">Загружаем дневник…</p> : <>
            <h2>{state.kind === 'invalid_date' ? 'Эта дата недоступна' : 'Не удалось загрузить дневник'}</h2>
            <p role="alert">{state.kind === 'error' ? state.message : 'Выберите день с 1 января 2020 года до сегодняшнего.'}</p>
            {state.kind === 'error' ? <button type="button" className="diary-secondary" disabled={date === null} onClick={() => date !== null && void load(date)}>Попробовать ещё раз</button> : null}
          </>}
        </section>}
        {state.kind !== 'ok' || state.day.entries.length > 0 ? <div className="diary-capture"><DiaryCaptureLink /><p>Снимок → результат → «в дневник»</p></div> : null}
      </div>
    </main>
  </div>;
}
