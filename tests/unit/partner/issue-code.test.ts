import { describe, expect, it, vi } from 'vitest';
import { generatePartnerCode, reservePartnerCode } from '../../../apps/api/src/partner/issue-code.js';

describe('выдача партнёрского кода', () => {
  it('генерирует восемь однозначно читаемых знаков в формате действующих кодов', () => {
    for (let i = 0; i < 100; i++) expect(generatePartnerCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it('повторяет вставку после коллизии и возвращает только записанный код', async () => {
    const insert = vi.fn(async (code: string) => code !== 'TAKEN234');
    const generate = vi.fn().mockReturnValueOnce('TAKEN234').mockReturnValue('FRESH234');
    expect(await reservePartnerCode(insert, generate)).toBe('FRESH234');
    expect(insert.mock.calls).toEqual([['TAKEN234'], ['FRESH234']]);
  });

  it('прерывает транзакцию после восьми коллизий', async () => {
    const insert = vi.fn(async () => false);
    await expect(reservePartnerCode(insert)).rejects.toThrow('partner_code_attempts_exhausted');
    expect(insert).toHaveBeenCalledTimes(8);
  });

  it('не считает ошибку БД коллизией', async () => {
    const insert = vi.fn(async () => { throw new Error('database unavailable'); });
    await expect(reservePartnerCode(insert)).rejects.toThrow('database unavailable');
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
