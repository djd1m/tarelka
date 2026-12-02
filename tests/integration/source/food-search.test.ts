// `SearchFoodCandidates` на настоящем PostgreSQL (AC-source-and-correct-6/7).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { SeedSynonymRow } from '@n4/shared';
import { loadFoodSynonyms, searchFoodCandidates, AUTO_CANDIDATE_LIMIT } from '@n4/db';
import { migratedPool, truncateAll } from '../../helpers/db.js';
import { importFdcDump } from '../../../scripts/import-fdc.js';
import pg from 'pg';

const FIXTURE_DIR = fileURLToPath(new URL('../../fixtures/fdc', import.meta.url));
const SEED_PATH = fileURLToPath(new URL('../../../packages/db/seed/food-synonym.ru.json', import.meta.url));
const SEED_ROWS: SeedSynonymRow[] = JSON.parse(readFileSync(SEED_PATH, 'utf8'));

describe('searchFoodCandidates (AC-source-and-correct-6/7)', () => {
  it('AC-6: точное совпадение выигрывает у триграммного — вторая стратегия НЕ выполняется (счётчик обращений)', async () => {
    const pool = await migratedPool('n4-tests-food-search-1');
    await truncateAll(pool);
    await importFdcDump(pool, FIXTURE_DIR, '2026-04-01');
    await loadFoodSynonyms(pool, SEED_ROWS);
    // Дополнительный БЛИЗКИЙ, но НЕ точный синоним — второй стратегии есть что найти,
    // если первая (точная) не остановит поиск.
    const foodItem = await pool.query<{ id: string }>('SELECT id FROM food_item LIMIT 1');
    await pool.query(
      `INSERT INTO food_synonym (name_ru, name_ru_normalized, food_item_id, curated_by)
       VALUES ('гречка вареная с маслом', 'гречка вареная с маслом', $1, 'test')`,
      [foodItem.rows[0]?.id],
    );

    const querySpy = vi.spyOn(pg.Pool.prototype, 'query');
    const found = await searchFoodCandidates(pool, { query: 'гречка варёная', mode: 'auto' });
    // Ровно ОДИН запрос к базе: точное совпадение нашло результат, вторая стратегия
    // (триграммы) не выполняется вовсе.
    expect(querySpy).toHaveBeenCalledTimes(1);
    querySpy.mockRestore();

    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe('item');
  }, 30_000);

  it('опечатка предлагается вручную, но не выбирается автоматически; случайная строка — промах', async () => {
    const pool = await migratedPool('n4-tests-food-search-2');
    await truncateAll(pool);
    await importFdcDump(pool, FIXTURE_DIR, '2026-04-01');
    await loadFoodSynonyms(pool, SEED_ROWS);

    const typo = await searchFoodCandidates(pool, { query: 'гречк вареная', mode: 'manual' });
    expect(typo.length).toBeGreaterThan(0);
    expect(await searchFoodCandidates(pool, { query: 'гречк вареная', mode: 'auto' })).toEqual([]);

    const nonsense = await searchFoodCandidates(pool, { query: 'автомобильное колесо', mode: 'auto' });
    expect(nonsense).toHaveLength(0);

    const manual = await searchFoodCandidates(pool, { query: 'мясо', mode: 'manual' });
    expect(manual.length).toBeLessThanOrEqual(20);
    const auto = await searchFoodCandidates(pool, { query: 'мясо', mode: 'auto' });
    expect(auto.length).toBeLessThanOrEqual(AUTO_CANDIDATE_LIMIT);
  }, 30_000);

  it('пустой запрос — пустой список, а НЕ «любое совпадение»', async () => {
    const pool = await migratedPool('n4-tests-food-search-3');
    await truncateAll(pool);
    await importFdcDump(pool, FIXTURE_DIR, '2026-04-01');
    await loadFoodSynonyms(pool, SEED_ROWS);
    expect(await searchFoodCandidates(pool, { query: '   ', mode: 'auto' })).toEqual([]);
  }, 30_000);
});

describe('безопасность автоматического сопоставления продуктов', () => {
  it('не заменяет отсутствующий продукт похожим словом, не теряет модификаторы и не доверяет candidates', async () => {
    const pool = await migratedPool('n4-tests-food-match-safety');
    await truncateAll(pool);
    await importFdcDump(pool, FIXTURE_DIR, '2026-04-01');
    await loadFoodSynonyms(pool, SEED_ROWS);
    // Удаляем точные aliases, если они есть в полной курации: проверяется сам поиск,
    // а не наличие двух конкретных строк в seed.
    const missing = ['сало', 'хлебец', 'сыр плавленый', 'рис жареный'];
    await pool.query('DELETE FROM food_synonym WHERE name_ru_normalized = ANY($1::text[])', [missing]);
    const temptation = await pool.query<{ similarity: number }>("SELECT word_similarity('сало','салат') AS similarity");
    expect(temptation.rows[0]?.similarity).toBeGreaterThanOrEqual(0.45);
    for (const query of missing) {
      expect(await searchFoodCandidates(pool, { query, mode: 'auto', modelCandidateSourceIds: ['салат', '168431'] }), query).toEqual([]);
    }
    const manual = await searchFoodCandidates(pool, { query: 'сало', mode: 'manual' });
    expect(manual.length).toBeGreaterThan(0); // человек по-прежнему может искать с опечаткой
  }, 30_000);

  it('не выбирает первый из двух точных синонимов, в том числе item против recipe', async () => {
    const pool = await migratedPool('n4-tests-food-match-ambiguity');
    await truncateAll(pool);
    await importFdcDump(pool, FIXTURE_DIR, '2026-04-01');
    await loadFoodSynonyms(pool, SEED_ROWS);
    const target = await pool.query<{ id: string }>("SELECT id FROM food_item WHERE source_id='168431'");
    await pool.query(`INSERT INTO food_synonym (name_ru,name_ru_normalized,food_item_id,curated_by)
      VALUES ('яблоко','яблоко',$1,'test-conflicting-curator')`, [target.rows[0]?.id]);
    expect(await searchFoodCandidates(pool, { query: 'ЯБЛОКО', mode: 'auto' })).toEqual([]);
    expect((await searchFoodCandidates(pool, { query: 'яблоко', mode: 'manual' })).length).toBe(2);

    await pool.query("DELETE FROM food_synonym WHERE curated_by='test-conflicting-curator'");
    await pool.query(`INSERT INTO food_synonym (name_ru,name_ru_normalized,recipe_parts,curated_by)
      VALUES ('яблоко','яблоко',$1::jsonb,'test-recipe-curator')`, [JSON.stringify([{ foodItemId: target.rows[0]?.id, share: 1 }])]);
    expect(await searchFoodCandidates(pool, { query: 'яблоко', mode: 'auto' })).toEqual([]);
  }, 30_000);
});
