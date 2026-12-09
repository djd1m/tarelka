'use client';

import { useState } from 'react';
import { mealSlotLabel, type DiaryDay, type DiaryEntry } from './diary-request';

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const pluralRules = new Intl.PluralRules('ru');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pluralCount(value: number, forms: readonly [string, string, string]): string {
  const form = pluralRules.select(value);
  return `${numberFormat.format(value)} ${forms[form === 'one' ? 0 : form === 'few' ? 1 : 2]}`;
}

export function DiaryIcon({ name }: { readonly name: 'left' | 'right' | 'calendar' | 'settings' | 'camera' | 'plate' | 'flame' }): React.JSX.Element {
  return <svg className="diary-icon" aria-hidden="true" viewBox="0 0 24 24">
    {name === 'left' ? <path d="m14 6-6 6 6 6" /> : null}
    {name === 'right' ? <path d="m10 6 6 6-6 6" /> : null}
    {name === 'calendar' ? <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18m-12 5h.01M14 16h.01" /></> : null}
    {name === 'settings' ? <><path d="m9 3-.8 2.2-2.3.8-2.1-.6L2 8.6l1.5 1.8v3.2L2 15.4l1.8 3.2 2.1-.6 2.3.8L9 21h6l.8-2.2 2.3-.8 2.1.6 1.8-3.2-1.5-1.8v-3.2L22 8.6l-1.8-3.2-2.1.6-2.3-.8L15 3z" /><circle cx="12" cy="12" r="3" /></> : null}
    {name === 'camera' ? <><path d="M4 6h4l2-2h4l2 2h4v14H4z" /><circle cx="12" cy="13" r="4" /></> : null}
    {name === 'plate' ? <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /></> : null}
    {name === 'flame' ? <path d="M12 3c1 5 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-7 0 3 2 4 3 5 2-2 2-5 0-9Z" /> : null}
  </svg>;
}

export function protectedDiaryPhoto(entry: DiaryEntry): string | null {
  if (!UUID.test(entry.recognition_id)) return null;
  const expected = `/api/v1/scans/${entry.recognition_id}/photo`;
  return entry.photo_url === expected ? expected : null;
}

function MealPhoto({ entry }: { readonly entry: DiaryEntry }): React.JSX.Element {
  const photo = protectedDiaryPhoto(entry);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const available = photo !== null && photo !== failedPhoto;
  return <span className={`diary-meal__thumb${available ? '' : ' diary-meal__thumb--empty'}`} aria-hidden="true">
    {available ? <img src={photo} alt="" width={74} height={90} loading="lazy" onError={() => setFailedPhoto(photo)} /> : <><DiaryIcon name="plate" /><small>Без фото</small></>}
  </span>;
}

export function diaryMealMass(entry: DiaryEntry): number | null {
  if (entry.items.length === 0 || !entry.items.every((item) => typeof item.mass_g === 'number' && Number.isFinite(item.mass_g) && item.mass_g > 0)) return null;
  return entry.items.reduce((sum, item) => sum + (item.mass_g as number), 0);
}

export function DiaryMealLink({ entry }: { readonly entry: DiaryEntry }): React.JSX.Element {
  const title = entry.items.map((item) => item.label_ru?.trim() || 'Продукт без названия').join(', ') || 'Сохранённое блюдо';
  const mass = diaryMealMass(entry);
  return <a className="diary-meal" href={`/result/${encodeURIComponent(entry.recognition_id)}`} aria-label={`Открыть блюдо: ${title}, ${numberFormat.format(entry.kcal_total)} ккал`}>
    <MealPhoto entry={entry} />
    <span className="diary-meal__body">
      <span className="diary-meal__slot">{mealSlotLabel(entry.meal_slot)}</span>
      <strong className="diary-meal__name">{title}</strong>
      {mass !== null ? <span className="diary-meal__mass">{numberFormat.format(mass)} г</span> : null}
      {entry.items.some((item) => item.unmatched === true) ? <span className="diary-meal__mass">Есть продукты без данных в базе</span> : null}
    </span>
    <span className="diary-meal__right">
      <strong className="diary-meal__kcal">{numberFormat.format(entry.kcal_total)}<small>ккал</small></strong>
      <span className="diary-meal__open" aria-hidden="true">Открыть <DiaryIcon name="right" /></span>
    </span>
  </a>;
}

export function DiarySummary({ day }: { readonly day: DiaryDay }): React.JSX.Element {
  return <>
    <section className="diary-nutrition" aria-label="Итог дня">
      <div className="diary-nutrition__energy"><strong>{numberFormat.format(day.totals.kcal)}</strong><span>калорий за день</span></div>
      <div className="diary-nutrition__macros">
        {([['protein', 'белки'], ['fat', 'жиры'], ['carb', 'углеводы']] as const).map(([key, label]) => <div key={key} className={`diary-nutrition__macro diary-nutrition__macro--${key}`}><div><strong>{numberFormat.format(day.totals[key])} г</strong><small>{label}</small></div></div>)}
      </div>
    </section>
    <div className="diary-streak" aria-label="Серия дней с дневником">
      <p><DiaryIcon name="flame" /><span><strong>{pluralCount(day.streak.days, ['день', 'дня', 'дней'])}</strong> с дневником</span></p>
      {day.streak.frozen_days.length > 0 ? <p className="diary-streak__frozen">Заморожено: {day.streak.frozen_days.join(', ')}</p> : null}
    </div>
  </>;
}

export function DiaryCaptureLink({ empty = false }: { readonly empty?: boolean }): React.JSX.Element {
  return <a className="diary-primary" href="/"><DiaryIcon name="camera" />{empty ? 'Добавить блюдо сегодня' : 'Распознать блюдо'}</a>;
}

export function DiaryMeals({ day }: { readonly day: DiaryDay }): React.JSX.Element {
  return <section className="diary-meals" aria-label="Приёмы пищи">
    <div className="diary-section-heading"><h2>Приёмы пищи</h2><span>{day.entries.length === 0 ? 'Нет записей' : pluralCount(day.entries.length, ['запись', 'записи', 'записей'])}</span></div>
    {day.entries.length === 0 ? <section className="diary-empty">
      <div className="diary-empty__icon" aria-hidden="true"><DiaryIcon name="plate" /></div>
      <h2>Пока нет записей</h2>
      <p>Здесь появятся блюда, сохранённые через «в дневник» после распознавания.</p>
      <DiaryCaptureLink empty />
      <small>Новый снимок можно сохранить в сегодняшнем дневнике.</small>
    </section> : <>
      <ul className="diary-meal-list">{day.entries.map((entry) => <li key={entry.entry_id}><DiaryMealLink entry={entry} /></li>)}</ul>
      <p className="diary-info-note">Нажмите на блюдо, чтобы открыть его состав, порции и результат распознавания.</p>
    </>}
  </section>;
}
