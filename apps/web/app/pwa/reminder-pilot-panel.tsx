'use client';

import { useEffect, useState } from 'react';
import type { PwaCurrentState, PwaPreferences, PwaPushDiagnostics } from '@n4/shared';
import { pilotStatus, readPilotDiagnostics, suggestPilotTime } from './reminder-pilot';
import styles from './reminder-panel.module.css';

const mealName = { lunch: 'Обед', dinner: 'Ужин' } as const;

export function PilotTimeChoice({ draft, disabled, update }: {
  readonly draft: PwaPreferences;
  readonly disabled: boolean;
  readonly update: (patch: Partial<PwaPreferences>) => void;
}) {
  const [message, setMessage] = useState<{ draft: PwaPreferences; text: string } | null>(null);
  const selected = (['lunch', 'dinner'] as const).filter(category => draft[category].enabled && draft[category].mode !== 'once');
  if (!selected.length) return null;
  return <div className={styles.pilot}>
    <strong>Подготовить первое напоминание</strong>
    <p className={styles.helper}>Кнопка меняет только время. Подтвердите расписание внизу формы.</p>
    <div className={styles.actions}>{selected.map(category =>
      <button key={category} type="button" className={styles.secondary} disabled={disabled} onClick={() => {
        const now = Date.now();
        const suggestion = suggestPilotTime(draft, now);
        if ('error' in suggestion) { setMessage({ draft, text: suggestion.error }); return; }
        if (draft[category].mode === 'weekdays') {
          const day = new Intl.DateTimeFormat('en', { timeZone: draft.timezone, weekday: 'short' }).format(now + 300000);
          if (day === 'Sat' || day === 'Sun') {
            setMessage({ draft, text: 'В выходные проверка по будням недоступна.' });
            return;
          }
        }
        setMessage(null);
        update({ [category]: { ...draft[category], time: suggestion.time } });
      }}>{mealName[category]} через 5 минут</button>)}</div>
    {message?.draft === draft ? <p role="status" className={styles.error}>{message.text}</p> : null}
    <p className={styles.helper}>Для повторной проверки выберите другой приём пищи. Интервал для каждого — от 20 часов.</p>
  </div>;
}

function when(item: NonNullable<PwaPushDiagnostics['next']>, timezone: string): string {
  const time = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone,
  }).format(new Date(item.scheduled_at));
  return mealName[item.category] + ' · ' + time;
}

/** Only the server can confirm pilot eligibility. Never retain a previous response during a new read. */
export function PilotDiagnostics({ current }: { readonly current: PwaCurrentState }) {
  const [result, setResult] = useState<PwaPushDiagnostics | 'failed' | 'checking' | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (document.visibilityState !== 'visible') return;
    const abort = new AbortController();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        abort.abort();
        setResult(null);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    void readPilotDiagnostics(current, abort.signal).then(data => {
      if (!abort.signal.aborted) setResult(data);
    }).catch(() => { if (!abort.signal.aborted) setResult('failed'); });
    return () => {
      abort.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [current, revision]);

  if (!result || !current.preferences) return null;
  const zone = current.preferences.timezone;
  const checking = result === 'checking';
  const refresh = () => {
    setResult('checking');
    setRevision(value => value + 1);
  };
  return <section className={styles.pilot} aria-label="Проверка отправки" aria-busy={checking}>
    <strong>Проверка отправки</strong>
    <div role="status">
      {checking ? <p>Проверяем…</p> : result === 'failed' ? <p>Статус отправки пока недоступен.</p> : <>
        {result.last && <p>{when(result.last, zone)}</p>}
        <p>{pilotStatus(result.last)}</p>
        <p className={styles.helper}>{result.next ? 'Следующая проверка по расписанию · ' + when(result.next, zone) + ' · ' + zone : 'Следующая проверка не назначена.'}</p>
        <p className={styles.helper}>На отправку есть 15 минут. Учитываются пауза и тихие часы.</p>
      </>}
    </div>
    <button type="button" className={styles.refresh} disabled={checking} onClick={refresh}>Проверить отправку</button>
  </section>;
}
