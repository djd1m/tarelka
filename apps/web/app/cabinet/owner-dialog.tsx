'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './owner.module.css';

interface Props {
  readonly title: string;
  readonly onClose: () => void;
  readonly busy?: boolean;
  readonly children: ReactNode;
}

/** Native modality keeps focus in the panel. Unmounting on session change also clears the form. */
export function OwnerDialog({ title, onClose, busy, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref} className={styles.dialog} aria-labelledby={titleId} aria-busy={busy}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    >
      <div className={styles.dialogHeading}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className={styles.close} disabled={busy} aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      {children}
    </dialog>
  );
}
