import { useId } from 'react';
import type { PwaPreferences } from '@n4/shared';
import { mealFrequency, retimeMeal, switchMeal } from './smart-settings';
import styles from './reminder-panel.module.css';

type Patch = (value: Partial<PwaPreferences>) => void;
const meals = ['lunch', 'dinner'] as const;

export function MealSettings({ draft, original, disabled, editing, toggleEdit, update, toggle }: {
  readonly draft: PwaPreferences;
  readonly original: PwaPreferences | null;
  readonly disabled: boolean;
  readonly editing: boolean;
  readonly toggleEdit: () => void;
  readonly update: Patch;
  readonly toggle: Patch;
}) {
  const descriptionId = useId();
  const hasOnce = meals.some(key => draft[key].mode === 'once');
  return <div className={styles.card}>
    {meals.map(key => {
      const meal = draft[key];
      const name = key === 'lunch' ? 'Обед' : 'Ужин';
      const when = meal.mode === 'once' && meal.once_at
        ? new Date(meal.once_at).toLocaleDateString('ru-RU', { timeZone: draft.timezone, day: 'numeric', month: 'short' })
        : mealFrequency(meal.enabled ? meal : switchMeal(meal, true, original?.[key])).toLowerCase();
      return <div key={key} className={styles.meal}>
        <label className={styles.switch}>
          <span>{name}<small id={descriptionId + key}>{meal.time} · {when}</small></span>
          <input type="checkbox" checked={meal.enabled} disabled={disabled} aria-label={name} aria-describedby={descriptionId + key}
            onChange={event => toggle({ [key]: switchMeal(meal, event.target.checked, original?.[key]) })}/>
        </label>
        {editing && <div className={styles.editor}>
          <input className={styles.input} type="time" required value={meal.time}
            disabled={disabled} aria-label={key === 'lunch' ? 'Время обеда' : 'Время ужина'}
            onChange={event => update({ [key]: retimeMeal(meal, event.target.value, draft.timezone) })}/>
          {meal.mode === 'once' ? <small>Один раз</small> : meal.enabled ? (
            <select className={styles.input} aria-label={key === 'lunch' ? 'Повтор обеда' : 'Повтор ужина'}
              value={meal.mode ?? 'daily'} disabled={disabled}
              onChange={event => update({ [key]: event.target.value === 'weekdays'
                ? { ...meal, mode: 'weekdays' } : { enabled: true, time: meal.time } })}>
              <option value="weekdays">По будням</option>
              <option value="daily">Каждый день</option>
            </select>
          ) : null}
        </div>}
      </div>;
    })}
    <button className={styles.expand} type="button" disabled={disabled} aria-expanded={editing} onClick={toggleEdit}>
      {editing ? 'Скрыть время' : 'Изменить время'}<span aria-hidden="true">›</span>
    </button>
    {editing && hasOnce && <p className={styles.helper}>Дата разового напоминания останется прежней.</p>}
  </div>;
}

export function PrivacySettings({ draft, disabled, toggle, previews, remaining }: {
  readonly draft: PwaPreferences;
  readonly disabled: boolean;
  readonly toggle: Patch;
  readonly previews: readonly { title: string; body: string }[];
  readonly remaining: number | undefined;
}) {
  const privacyId = useId();
  return <div className={styles.card}>
    <label className={styles.switch}>
      <span>Остаток снимков в пуше</span>
      <input type="checkbox" aria-describedby={privacyId}
        checked={draft.show_remaining} disabled={disabled} onChange={event => toggle({ show_remaining: event.target.checked })}/>
    </label>
    <p id={privacyId} className={styles.helper}>Число будет видно на экране блокировки.</p>
    {previews.length > 0 && <figure className={styles.preview} aria-label="Предпросмотр уведомления">
      <span className={styles.plate} aria-hidden="true" />
      <div><strong>Тарелка</strong>{previews.map((copy, index) => <p key={index}>{copy.body}</p>)}</div>
    </figure>}
    {draft.show_remaining && remaining === undefined && <p className={styles.helper}>Остаток неизвестен или у вас Pro. Число не добавим.</p>}
  </div>;
}
