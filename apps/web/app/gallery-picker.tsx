'use client';

import type { ReactNode, Ref } from 'react';

/** A real file control receives the tap; no hidden input or delayed synthetic gesture. */
export function GalleryPicker({ children, className = '', disabled = false, onPick, inputRef }: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly onPick: (file: File) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
}) {
  return <label className={`${className} gallery-picker`} aria-disabled={disabled}>
    {children}
    <input ref={inputRef} type="file" accept="image/*" aria-label="выбрать фото из галереи" disabled={disabled} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) onPick(file);
    }} />
  </label>;
}
