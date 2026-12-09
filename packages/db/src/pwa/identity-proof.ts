import type { DbClient } from '../pool.js';
import { revokePwaInstallations } from './repository.js';

/**
 * Caller holds global→ALL current/target/proof accounts→sessions. An opaque proof
 * can retire exactly its old installation; it cannot adopt an actor, preferences,
 * endpoint or budget and cannot revoke a sibling installation on that old session.
 */
export async function retireForeignPwaProof(db: DbClient, installationHash: string | undefined, currentSessionId: string): Promise<boolean> {
  if (!installationHash) return false;
  if (!/^[0-9a-f]{64}$/.test(installationHash)) throw new Error('pwa_invalid_proof');
  const proof = (await db.query<{ id: string; device_session_id: string; state: string }>(
    'SELECT id,device_session_id,state FROM pwa_installation WHERE install_token_hash=$1', [installationHash])).rows[0];
  if (!proof) return true; // Discard an unknown obsolete cookie, without touching any row.
  if (proof.device_session_id === currentSessionId) return false;
  if (proof.state !== 'revoked') await revokePwaInstallations(db, [proof.id], 'revoked');
  return true;
}
