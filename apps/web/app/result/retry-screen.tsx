'use client';

import { useRef, useState } from 'react';
import { GalleryPicker } from '../gallery-picker';
import { uploadCapture } from '../capture-upload';
import { LimitScreen, type LimitScreenProps } from '../limit/screen';
import { parseQuotaKind } from '../limit/quota-kind';
import type { ScanResultResponse } from './result-screen';

export function scanFailureMessage(reason: string | null | undefined): string {
  if (reason === 'no_food_detected') return 'Фото загрузилось, но распознать на нём еду не удалось. Попробуйте выбрать другой снимок, где блюдо видно крупным планом.';
  if (reason === 'no_food_matched') return 'Еду на фото не удалось сопоставить со справочником продуктов. Попробуйте другой снимок блюда.';
  if (reason === 'timeout' || reason === 'provider_timeout' || reason === 'provider_unavailable') return 'Сервис распознавания временно не ответил. Вы можете выбрать фото ещё раз или попробовать позже.';
  return 'Фото получено, но завершить распознавание не удалось. Выберите другое фото или попробуйте позже.';
}

export function ScanRetryScreen({ scan }: { readonly scan: ScanResultResponse & { readonly failure_reason?: string | null } }) {
  const active = useRef(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(true);
  const [limit, setLimit] = useState<LimitScreenProps | null>(null);
  const pick = async (file: File): Promise<void> => {
    if (active.current) return;
    active.current = true; setSending(true); setMessage(null);
    try {
      const outcome = await uploadCapture(file);
      if (outcome.kind === 'queued') { window.location.assign(`/result/${outcome.scanId}`); return; }
      if (outcome.kind === 'limit') setLimit({ scope: outcome.scope, resetAt: outcome.resetAt, quotaKind: outcome.quotaKind });
      else setMessage(outcome.message);
    } catch { setMessage('Не удалось отправить фото. Попробуйте выбрать его ещё раз.'); }
    finally { active.current = false; setSending(false); }
  };
  if (limit) return <LimitScreen {...limit} />;
  if (scan.failure_reason && ['quota_exhausted_user', 'quota_exhausted_global', 'quota_exhausted_escalation', 'quota_exhausted_ip'].includes(scan.failure_reason)) {
    const quotaKind = parseQuotaKind(scan.quota_kind);
    const details = scan.quota_details;
    const scope = typeof details?.scope === 'string' ? details.scope : scan.failure_reason === 'quota_exhausted_user' ? 'user' : 'global';
    const resetAt = quotaKind !== 'free_trial' && typeof details?.reset_at === 'string' ? details.reset_at : undefined;
    return <LimitScreen scope={scope} resetAt={resetAt} quotaKind={quotaKind} />;
  }
  return <main className="result scan-retry">
    <h1>Не удалось распознать фото</h1>
    {scan.photo_url && showPhoto ? <img className="scan-retry__photo" src={scan.photo_url} alt="выбранное фото" onError={() => setShowPhoto(false)} /> : null}
    <p>{scanFailureMessage(scan.failure_reason)}</p>
    {sending ? <p role="status">Загружаем выбранное фото…</p> : null}
    {message ? <p role="alert">{message}</p> : null}
    <GalleryPicker className="btn btn--primary btn--wide" disabled={sending} onPick={(file) => { void pick(file); }}>Выбрать другое фото</GalleryPicker>
    <a href="/" className="btn btn--ghost btn--wide">Открыть камеру</a>
  </main>;
}
