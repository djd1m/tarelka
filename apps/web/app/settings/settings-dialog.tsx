'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import styles from './settings.module.css';

/** Native modal supplies background inertness and focus containment in browser/WebView. */
export function SettingsDialog({ open, title, onDismiss, fallbackFocus, children }: {
  readonly open: boolean;
  readonly title: string;
  readonly onDismiss: () => void;
  readonly fallbackFocus: () => HTMLElement | null;
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const fallback = useRef(fallbackFocus);
  fallback.current = fallbackFocus;
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      node.showModal();
      node.querySelector<HTMLElement>('[data-dialog-initial]')?.focus();
    } else if (!open && node.open) {
      node.close();
      const target = trigger.current;
      if (target?.isConnected && !target.matches(':disabled') && target.getClientRects().length > 0) target.focus();
      else fallback.current()?.focus();
    }
  }, [open]);
  return <dialog ref={dialog} className={styles.dialog} aria-label={title} onKeyDown={(event) => {
    if (event.key !== 'Tab') return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
      .filter((node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
  }} onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
    <div className={styles.dialogHeader}>
      <h2>{title}</h2>
      <button className={styles.close} type="button" aria-label="Закрыть" onClick={onDismiss}>×</button>
    </div>
    {children}
  </dialog>;
}
