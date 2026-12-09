'use client';

import { useEffect } from 'react';
import { registerPublicWorker } from './install-controller';

/** Public assets only. No account bootstrap, notification permission or activation. */
export function PwaPublicWorkerBridge() {
  useEffect(() => { void registerPublicWorker().catch(() => undefined); }, []);
  return null;
}
