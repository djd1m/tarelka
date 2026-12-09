'use client';

// Экран дня (задача N4, «замкнуть путь пользователя»): «в дневник» на экране результата ведёт
// СЮДА. `GET /api/v1/diary?date=YYYY-MM-DD` — маршрут 4 канона (`routes/diary.ts`), требует
// активную сессию устройства — тот же приём восстановления после `401`, что и
// `capture-upload.ts` (создать сессию, повторить РОВНО один раз).
//
// Дата — календарная строка `YYYY-MM-DD` по Москве; «сегодня» вычисляется ТОЛЬКО в эффекте
// после монтирования (не при первом рендере) — иначе серверный и клиентский первый рендер
// могли бы разойтись на одну секунду вокруг полуночи, и React пометил бы это гидратационным
// расхождением. Тот же приём — для локальной подсказки согласия (`readLocalConsentStatus`):
// она читает `localStorage`, которого на сервере нет вовсе.

import { useCallback, useEffect, useState } from 'react';
import {
  canGoForward,
  mealSlotLabel,
  moscowDateString,
  shiftCalendarDate,
} from './diary-request';
import { readLocalConsentStatus, type LocalConsentStatus } from '../consent/local-status';
import { createDiaryDayLoader, type DiaryDayState } from './load-day';

export default function DiaryPage(): React.JSX.Element {
  const [date, setDate] = useState<string | null>(null);
  const [state, setState] = useState<DiaryDayState>({ kind: 'loading' });
  const [consentHint, setConsentHint] = useState<LocalConsentStatus>('unknown');
  const [loader] = useState(() => createDiaryDayLoader());
  const load = useCallback((targetDate: string) => loader.load(targetDate, setState), [loader]);

  useEffect(() => {
    const today = moscowDateString(new Date());
    setDate(today);
    setConsentHint(readLocalConsentStatus());
    void load(today);
    return () => loader.cancel();
  }, [load, loader]);

  const goToDate = (nextDate: string): void => {
    setDate(nextDate);
    void load(nextDate);
  };

  const today = moscowDateString(new Date());
  const forwardAllowed = date !== null && canGoForward(date, today);

  return (
    <main className="page diary" aria-label="экран дня">
      <nav className="legal-page__navigation" aria-label="разделы">
        <a href="/">Распознать еду</a>
        <a href="/settings">Настройки</a>
      </nav>
      <h1>Дневник</h1>

      <div className="limit__field">
        <label htmlFor="diary-date">Выбрать дату</label>
        <input id="diary-date" className="stepper__input" type="date" value={date ?? ''} disabled={date === null} max={date === null ? undefined : today} onChange={(event) => {
          const value = event.currentTarget.value;
          if (value && value <= today) goToDate(value);
        }} />
      </div>

      <nav className="diary__nav" aria-label="переключение даты">
        <button type="button" className="btn btn--ghost" disabled={date === null} onClick={() => date !== null && goToDate(shiftCalendarDate(date, -1))}>
          ← вчера
        </button>
        <span className="diary__date">{date ?? '…'}</span>
        <button type="button" className="btn btn--ghost" disabled={!forwardAllowed} onClick={() => date !== null && goToDate(shiftCalendarDate(date, 1))}>
          завтра →
        </button>
      </nav>

      {consentHint === 'declined' ? (
        <div className="card diary__consent-banner" role="status">
          <p>Согласие на обработку данных о питании не дано — дневник не ведётся.</p>
          <a href="/consent" className="btn btn--primary btn--tiny">
            дать согласие
          </a>
        </div>
      ) : null}

      {state.kind === 'loading' ? <p className="result__status">загрузка…</p> : null}
      {state.kind === 'error' ? <p className="result__status result__status--error">{state.message}</p> : null}
      {state.kind === 'invalid_date' ? <p className="result__status result__status--error">Эта дата недоступна.</p> : null}

      {state.kind === 'ok' ? (
        <>
          <section className="result__tiles" aria-label="итог дня">
            <div className="tile tile--kcal">
              <span className="tile__value">{state.day.totals.kcal}</span>
              <span className="tile__label">ккал</span>
            </div>
            <div className="tile">
              <span className="tile__value">{state.day.totals.protein}</span>
              <span className="tile__label">белки</span>
            </div>
            <div className="tile">
              <span className="tile__value">{state.day.totals.fat}</span>
              <span className="tile__label">жиры</span>
            </div>
            <div className="tile">
              <span className="tile__value">{state.day.totals.carb}</span>
              <span className="tile__label">углеводы</span>
            </div>
          </section>

          <div className="card diary__streak" aria-label="стрик">
            <p>
              Стрик: <strong>{state.day.streak.days}</strong> {state.day.streak.days === 1 ? 'день' : 'дней'} подряд
            </p>
            {state.day.streak.frozen_days.length > 0 ? (
              <p className="muted">заморожено: {state.day.streak.frozen_days.join(', ')}</p>
            ) : null}
          </div>

          {state.day.entries.length === 0 ? (
            <section className="diary__empty muted">
              <p>За этот день записей нет.</p>
              <p>Чтобы сохранить блюдо, нажмите «в дневник» на экране результата распознавания.</p>
              <a href="/" className="btn btn--primary btn--wide">Распознать блюдо</a>
            </section>
          ) : (
            <ul className="diary__entries">
              {state.day.entries.map((entry) => (
                // Задача N4 (дефект «нельзя вернуться к блюду и поделиться»): запись дня ведёт
                // на экран результата ТОГО ЖЕ скана (`recognition_id` уже есть в ответе маршрута
                // 4, `routes/diary.ts::entryPayload`) — там уже есть кнопка «поделиться».
                // Обычная ссылка, не JS-обработчик — тот же приём навигации, что у «к камере».
                <li key={entry.entry_id} className="diary__entry">
                  <a href={`/result/${entry.recognition_id}`} className="item diary__entry-link" aria-label={`открыть запись: ${mealSlotLabel(entry.meal_slot)}, ${entry.kcal_total} ккал`}>
                    <span className="diary__entry-meal">{mealSlotLabel(entry.meal_slot)}</span>
                    <span className="item__kcal">{entry.kcal_total} ккал</span>
                    <ul className="diary__entry-items muted">
                      {entry.items.map((item, index) => (
                        <li key={index}>
                          {item.unmatched === true ? `${item.label_ru ?? '—'} (нет в базе)` : `${item.label_ru ?? '—'}, ${item.mass_g ?? 0} г`}
                        </li>
                      ))}
                    </ul>
                    <span className="diary__entry-open" aria-hidden="true">
                      открыть и поделиться →
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      <a href="/" className="btn btn--ghost btn--wide result__back">
        к камере
      </a>
    </main>
  );
}
