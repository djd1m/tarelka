'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { subscribeAuthStateChanges } from '../auth/auth-lifecycle';
import { DiaryIcon } from './day-view';
import { moscowDateString } from './diary-request';
import { createPhotoMonthLoader, moveCalendarFocus, shiftCalendarMonth, type MarkerState } from './month-request';

const dateName = (date: string): string => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' }).format(new Date(`${date}T12:00:00Z`));

export function PhotoCalendar({ selected, onSelect }: { readonly selected: string; readonly onSelect: (date: string) => void }): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [focused, setFocused] = useState(selected);
  const [markers, setMarkers] = useState<MarkerState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const [loader] = useState(() => createPhotoMonthLoader());
  const month = focused.slice(0, 7), today = moscowDateString(new Date());
  const monthTitle = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' }).format(new Date(`${month}-01T12:00:00Z`));

  const clear = (): void => { loader.cancel(); setMarkers({ kind: 'loading' }); };
  const close = (restoreFocus = true): void => {
    clear(); setOpen(false); dialog.current?.close();
    if (restoreFocus) trigger.current?.focus();
  };
  useEffect(() => {
    // Auth changes can retain the cookie AND identical public auth/me flags. Invalidate on
    // actual mutations rather than trying to infer an actor from those flags.
    const invalidate = (): void => { loader.cancel(); setMarkers({ kind: 'loading' }); setOpen(false); dialog.current?.close(); };
    const hidden = (): void => { if (document.visibilityState === 'hidden') invalidate(); };
    const unsubscribe = subscribeAuthStateChanges(invalidate);
    window.addEventListener('blur', invalidate);
    window.addEventListener('pagehide', invalidate);
    window.addEventListener('pageshow', invalidate);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      loader.cancel(); unsubscribe();
      window.removeEventListener('blur', invalidate); window.removeEventListener('pagehide', invalidate); window.removeEventListener('pageshow', invalidate);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [loader]);
  useEffect(() => {
    if (!open) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    dialog.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [open, focused]);
  useEffect(() => {
    if (!open) return;
    void loader.load(month, setMarkers);
    return () => loader.cancel();
  }, [loader, month, open, retry]);

  const keyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key === 'Tab') {
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []).filter((button) => button.tabIndex >= 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      return;
    }
    if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-date')) return;
    const next = moveCalendarFocus(focused, event.key, today);
    if (next !== null) { event.preventDefault(); setFocused(next); }
  };
  const firstWeekday = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7;
  const numberOfDays = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((firstWeekday + numberOfDays) / 7) * 7 }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day < 1 || day > numberOfDays ? null : `${month}-${String(day).padStart(2, '0')}`;
  });

  return <>
    <button id="diary-date" ref={trigger} type="button" className="diary-calendar-field" aria-haspopup="dialog" aria-expanded={open} aria-label={`Выбрать дату: ${dateName(selected)}`} data-date={selected} data-max={today} onClick={() => { clear(); setFocused(selected); setOpen(true); }}><DiaryIcon name="calendar" />Выбрать дату</button>
    <dialog ref={dialog} className="diary-photo-calendar" aria-labelledby="diary-calendar-title" aria-describedby="diary-calendar-legend" onKeyDown={keyDown} onCancel={(event) => { event.preventDefault(); close(); }} onClose={() => { loader.cancel(); setOpen(false); setMarkers({ kind: 'loading' }); }}>
      <div className="diary-photo-calendar__header">
        <button type="button" className="diary-secondary diary-icon-button" aria-label="Предыдущий месяц" disabled={month <= '2020-01'} onClick={() => setFocused(shiftCalendarMonth(focused, -1))}><DiaryIcon name="left" /></button>
        <h2 id="diary-calendar-title" aria-live="polite">{monthTitle}</h2>
        <button type="button" className="diary-secondary diary-icon-button" aria-label="Следующий месяц" disabled={month >= today.slice(0, 7)} onClick={() => { const next = shiftCalendarMonth(focused, 1); setFocused(next > today ? today : next); }}><DiaryIcon name="right" /></button>
      </div>
      <table role="grid" aria-label={monthTitle} className="diary-photo-calendar__grid">
        <thead><tr>{['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => <th scope="col" key={day}>{day}</th>)}</tr></thead>
        <tbody>{Array.from({ length: cells.length / 7 }, (_, week) => <tr key={week}>{cells.slice(week * 7, week * 7 + 7).map((date, index) => {
          const marked = date !== null && markers.kind === 'ok' && markers.days.includes(date);
          return <td key={date ?? `blank-${index}`} aria-selected={date === selected}>{date === null ? null : <button type="button" className="diary-photo-calendar__day" data-date={date} data-marked={marked || undefined} aria-current={date === today ? 'date' : undefined} aria-label={`${dateName(date)}${date === today ? ', сегодня' : ''}${date === selected ? ', выбранная дата' : ''}${marked ? ', есть снимки еды' : ''}`} tabIndex={date === focused ? 0 : -1} disabled={date > today} onFocus={() => setFocused(date)} onClick={() => { onSelect(date); close(); }}>{Number(date.slice(8))}{marked ? <span className="diary-photo-calendar__dot" aria-hidden="true" /> : null}</button>}</td>;
        })}</tr>)}</tbody>
      </table>
      <div className="diary-photo-calendar__status" aria-live="polite" aria-busy={markers.kind === 'loading'}>
        {markers.kind === 'loading' ? <p>Загружаем отметки…</p> : markers.kind === 'error' ? <><p role="alert">Не удалось загрузить отметки</p><button className="diary-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>Повторить</button></> : <p>{markers.days.length === 0 ? 'В этом месяце нет отметок.' : 'Отметки снимков загружены.'}</p>}
      </div>
      <p id="diary-calendar-legend" className="diary-photo-calendar__legend"><span aria-hidden="true">●</span> Есть распознанные снимки еды. Блюда сохраняются в дневник отдельно; файл снимка может быть удалён.</p>
      <button type="button" className="diary-secondary diary-photo-calendar__close" onClick={() => close()}>Закрыть</button>
    </dialog>
  </>;
}
