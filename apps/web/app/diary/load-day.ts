import { buildDiaryUrl, parseDiaryDayResponse, type DiaryDay } from './diary-request';

export type DiaryDayState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'invalid_date' }
  | { readonly kind: 'ok'; readonly day: DiaryDay };

/** Only the currently selected date may update the view, even if abort arrives too late. */
export function createDiaryDayLoader(fetcher: typeof fetch = fetch) {
  let generation = 0;
  let active: AbortController | undefined;
  const cancel = (): void => { generation++; active?.abort(); active = undefined; };
  const load = async (date: string, update: (state: DiaryDayState) => void): Promise<void> => {
    cancel();
    const attempt = generation;
    const controller = new AbortController();
    active = controller;
    const current = (): boolean => attempt === generation && !controller.signal.aborted;
    const getDay = () => fetcher(buildDiaryUrl(date), { credentials: 'same-origin', signal: controller.signal });
    update({ kind: 'loading' });
    try {
      let response = await getDay();
      if (!current()) return;
      if (response.status === 401) {
        await fetcher('/api/v1/auth/device', { method: 'POST', credentials: 'same-origin', signal: controller.signal });
        if (!current()) return;
        response = await getDay();
        if (!current()) return;
      }
      const outcome = await parseDiaryDayResponse(response);
      if (!current()) return;
      if (outcome.kind === 'unauthenticated') update({ kind: 'error', message: 'Не удалось открыть сессию — обновите страницу.' });
      else update(outcome);
    } catch {
      if (current()) update({ kind: 'error', message: 'Нет соединения — проверьте сеть и попробуйте ещё раз.' });
    } finally {
      if (active === controller) active = undefined;
    }
  };
  return { load, cancel };
}
