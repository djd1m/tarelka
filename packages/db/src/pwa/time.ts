/** Local wall-clock mapping. Fold picks the FIRST instant; gap has no occurrence. */
function parts(at: Date, zone: string): { date: string; hour: number; minute: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (key: string) => p.find(v => v.type === key)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute')) };
}
export function pwaWallTime(at: Date, zone: string): { date: string; time: string } {
  const { date, hour, minute } = parts(at, zone);
  return { date, time: String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') };
}
/** The calendar date has already been resolved in the user's time zone. */
export function isPwaWeekday(date: string): boolean {
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  return day >= 1 && day <= 5;
}
export function nextPwaOccurrence(now: Date, timezone: string, time: string, mode: 'daily' | 'weekdays' = 'daily'): Date {
  const current = parts(now, timezone);
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  const day = Date.parse(`${current.date}T00:00:00Z`);
  for (let d = 0; d < 8; d += 1) {
    const wall = day + d * 86400000 + (hour * 60 + minute) * 60000;
    const targetDate = new Date(wall).toISOString().slice(0, 10);
    if (mode === 'weekdays' && !isPwaWeekday(targetDate)) continue;
    const offsets = new Set<number>();
    for (let h = -36; h <= 36; h += 6) {
      const sample = new Date(wall + h * 3600000), local = parts(sample, timezone);
      offsets.add(Date.parse(`${local.date}T00:00:00Z`) + (local.hour * 60 + local.minute) * 60000 - sample.getTime());
    }
    const matches = [...offsets].map(offset => wall - offset).filter(t => {
      const local = parts(new Date(t), timezone); return local.date === targetDate && local.hour === hour && local.minute === minute;
    }).sort((a, b) => a - b);
    if (matches[0] !== undefined && matches[0] > now.getTime()) return new Date(matches[0]);
  }
  throw new Error('pwa_time_unavailable');
}
