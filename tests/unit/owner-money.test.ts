import { describe, expect, it } from 'vitest';
import { partnerLabels } from '../../apps/web/app/cabinet/owner-labels';
import { money, payable, totalPayable } from '../../apps/web/app/cabinet/owner-money';
import { parseRubInput, type OwnerPartnerRow } from '../../apps/web/app/cabinet/cabinet-request';

const anna: OwnerPartnerRow = {
  partner_id: 'p1', display_name: 'Партнёр', balance_minor: 1029000, available_minor: 857500,
  held_for_review_minor: 24500, payable_minor: 833000,
};

describe('Выплаты владельца', () => {
  it('uses the post-review limit sent by the server, including fractional rubles', () => {
    expect(payable(anna)).toBe(833000);
    expect(money(payable(anna))).toBe('8\u00a0330 ₽');
    expect(money(833001)).toBe('8\u00a0330,01 ₽');
    expect(parseRubInput(money(833001).replace(' ₽', ''))).toBe(833001);
    expect(payable({ ...anna, payable_minor: 0 })).toBe(0);
  });
  it('never substitutes the unadjusted balance for a missing or invalid limit', () => {
    const { partner_id, display_name, available_minor, balance_minor } = anna;
    const legacy = { partner_id, display_name, available_minor, balance_minor };
    expect(payable(legacy)).toBeUndefined();
    expect(money(payable(legacy))).toBe('—');
    expect(totalPayable([anna, legacy])).toBeUndefined();
    expect(payable({ ...anna, payable_minor: Number.NaN })).toBeUndefined();
    expect(totalPayable([anna, { ...anna, payable_minor: Number.MAX_SAFE_INTEGER }])).toBeUndefined();
  });
  it('never offsets a payment owed to one partner with debt from another', () => {
    expect(totalPayable([])).toBe(0);
    expect(totalPayable([anna, { ...anna, partner_id:'p2', payable_minor:441000 },
      { ...anna, partner_id:'p3', payable_minor:-5000 }])).toBe(1274000);
  });
});

it('distinguishes namesakes in every action regardless of the initial selection', () => {
  const second = { ...anna, partner_id:'p2' };
  const third = { ...anna, display_name:'Другой', partner_id:'p3' };
  const label = partnerLabels([third, second, anna]);
  expect(label(anna)).not.toBe(label(second));
  expect(label(third)).toBe('Другой');
});
