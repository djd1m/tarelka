import type { PwaCategory, PwaCurrentState, PwaMealChoice, PwaPreferences } from '@n4/shared';
import { beginReminderEnable, saveReminderPreferences, subscriptionMatchesKey, type ReminderBrowser } from './reminder-browser';
import { prepareReminderUi, ReminderUiError, suggestedReminderPreferences, type PreparedReminder } from './reminder-request';

const minute = 60_000;
export const freshCaptureMs = 15 * minute;
export type SmartOffer = {
  kind: 'tomorrow' | 'cook' | 'weekdays';
  category: PwaCategory;
  meal: PwaMealChoice;
};
export type SmartContext = { browser: ReminderBrowser; prepared: PreparedReminder; preferences: PwaPreferences };

function localTime(at: Date): string {
  return [at.getHours(), at.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
}

export function canSchedule(time: string, preferences: PwaPreferences): boolean {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const { start, end } = preferences.quiet;
  return start === end || (start < end ? time < start || time >= end : time < start && time >= end);
}

/** Only an explicit camera capture is eligible. A missing capture means the camera's timer button. */
export function planSmartOffer(preferences: PwaPreferences, current: PwaCurrentState | null,
  captureAt: number | null, now = Date.now()): SmartOffer | null {
  if (current?.state === 'revoked' || (preferences.paused_until && Date.parse(preferences.paused_until) > now)) return null;
  // Never reinterpret another time zone's existing schedule in the device clock.
  if (preferences.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone) return null;
  const photo = captureAt !== null;
  if (photo && (!Number.isSafeInteger(captureAt) || captureAt > now || now - captureAt > freshCaptureMs)) return null;
  if (current?.prompt_category) {
    const category = current.prompt_category, { enabled, time } = preferences[category];
    if (!photo || !current.repeat_eligible || enabled || !canSchedule(time, preferences)) return null;
    return { kind: 'weekdays', category, meal: { enabled: true, mode: 'weekdays', time } };
  }
  const at = new Date(captureAt ?? now + 15 * minute);
  const hour = at.getHours();
  if (photo && (hour < 11 || hour === 16 || hour >= 22)) return null;
  const category = hour < 16 ? 'lunch' : 'dinner';
  if (preferences[category].enabled) return null;
  if (photo) {
    const minutes = at.getMinutes();
    at.setDate(at.getDate() + 1);
    // A spring-forward gap has no corresponding local time. Do not silently shift the offer.
    if (at.getHours() !== hour || at.getMinutes() !== minutes) return null;
    at.setMinutes(minutes - 5, 0, 0);
    if (at.getHours() * 60 + at.getMinutes() !== hour * 60 + minutes - 5) return null;
  }
  const time = localTime(at);
  if (!canSchedule(time, preferences)) return null;
  return { kind: photo ? 'tomorrow' : 'cook', category,
    meal: { enabled: true, time, mode: 'once', once_at: at.toISOString() } };
}

/** A read-only preview cannot create an installation, replace a binding or ask for permission. */
export function smartContext(prepared: PreparedReminder, browser: ReminderBrowser): SmartContext | null {
  if (browser.permission() === 'denied') return null;
  if (!prepared.available) {
    if (!prepared.needsBrowser || browser.existing) return null;
  } else {
    if (prepared.actor.resetRequired || prepared.actor.remaining === 0 || prepared.current.state === 'revoked') return null;
    if (prepared.current.state === 'active') {
      if (browser.permission() !== 'granted' || !browser.existing ||
        !subscriptionMatchesKey(browser.existing, prepared.capabilities.public_key)) return null;
    } else if (browser.existing) return null;
  }
  const prefs = (prepared.available && prepared.current.preferences) || suggestedReminderPreferences();
  return { prepared, browser, preferences: prefs.paused_until && Date.parse(prefs.paused_until) <= Date.now()
    ? { ...prefs, paused_until: null } : prefs };
}

export async function activateSmartOffer(context: SmartContext, offer: SmartOffer, signal: AbortSignal,
  fetcher: typeof fetch = fetch): Promise<PwaCurrentState> {
  const { browser, preferences } = context;
  let { prepared } = context;
  const stale = () => new ReminderUiError(409, 'changed_binding');
  if (signal.aborted || !smartContext(prepared, browser) || preferences[offer.category].enabled ||
    preferences.paused_until !== null || !canSchedule(offer.meal.time, preferences)) throw stale();
  const next = { ...preferences, [offer.category]: offer.meal };
  if (offer.kind === 'weekdays' && (!prepared.available || !prepared.current.repeat_eligible ||
    prepared.current.prompt_category !== offer.category)) throw stale();
  if (prepared.available && prepared.current.state === 'active') {
    return saveReminderPreferences(prepared.current, next, signal, fetcher);
  }
  if (!prepared.available) {
    // No installation yet. Keep the system dialog synchronous in the tap on iOS.
    // In particular, "Don't allow" never creates a device or a server binding.
    const permission = browser.permission() === 'default' ? await browser.requestPermission() : browser.permission();
    if (permission !== 'granted') throw new ReminderUiError(422, permission === 'denied' ? 'permission_denied' : 'permission_default');
    if (signal.aborted) throw stale();
    prepared = await prepareReminderUi(signal, fetcher);
    if (!prepared.available || prepared.current.state !== 'unbound' || !smartContext(prepared, browser) ||
      browser.permission() !== 'granted' || signal.aborted) throw stale();
  }
  return beginReminderEnable({ prepared, browser, preferences: next,
    confirmRebind: false, replaceExisting: false, signal }, fetcher);
}
