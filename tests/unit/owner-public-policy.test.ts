import { expect, it } from 'vitest';
import { OWNER_EMAILS, VERIFIED_OWNER_DIGESTS } from '../../apps/api/src/auth/verified-owners.js';
import { isOwnerAccount, OWNER_TELEGRAM_USER_IDS } from '../../apps/api/src/routes/admin.js';

it('ships the public checkout with no owner grants and denies an unrelated verified account', () => {
  expect(OWNER_EMAILS).toEqual([]);
  expect(VERIFIED_OWNER_DIGESTS).toEqual([]);
  expect(OWNER_TELEGRAM_USER_IDS).toEqual([]);
  const account = {
    accountId: 'aa394bb1-e7db-47aa-aa52-a399778acba5',
    emailVerified: true,
    email: 'owner@fixture.test',
    telegramUserId: '123456789',
  };
  expect(isOwnerAccount(account, {})).toBe(false);
  expect(isOwnerAccount(account, { ownerEmails: [], ownerTelegramUserIds: [] })).toBe(false);
});
