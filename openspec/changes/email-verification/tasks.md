# Tasks

## 1. PLAN / VALIDATE

- [x] 1.1 Прочитать фактические Tarelka/Clipmkr auth/session/trial/erase и свежие primary Resend docs.
- [x] 1.2 Зафиксировать mandatory pending registration, legacy access, issuing/session contract и env.
- [x] 1.3 Написать пять feature-scoped SPARC ролей, угрозы/гонки, traceability и config/DNS handoff.
- [x] 1.4 Выполнить авторский requirements self-check и strict OpenSpec check, подготовить PLAN receipt.
- [x] 1.5 Независимый reviewer валидирует точную финальную ревизию спецификации до реализации.

## 2. IMPLEMENT (после принятого VALIDATE)

- [x] 2.1 Integration owner: additive schema/privileges/migration number, API config и compose-only env.
- [x] 2.2 Pending register202 и atomic complete201; disabled без persistence и без binding/merge.
- [x] 2.3 Legacy verification send/confirm; ownership, expiry, replay/resend и revocation hooks.
- [x] 2.4 PostgreSQL admission/caps/cleanup и fixed Resend adapter accepted/failed/unknown outsideTX.
- [x] 2.5 Settings и fixed registration/existing pages, fragment-before-async, same/foreign-cookie proof.
- [x] 2.6 me/focus refresh, honest unavailable/offline/retry, no forced TG and no optimisticverified.

## 3. VERIFY / REVIEW

- [x] 3.1 Unit/API/browser synthetic capture checks; config/cache/log/bundle/Origin/input tests.
- [x] 3.2 Real PostgreSQL concurrent consume/resend/admission/revoke/erase/unique-registration tests.
- [x] 3.3 Legacy email/TG/anonymous/diary/Free regression, guard red/green mutation evidence.
- [x] 3.4 tests/lint/build/env-wiring на точном финальном commit; fill actual criterion coverage.
- [x] 3.5 Независимое ревью accepted spec + validation + implementation; close blocker/high.

## 4. Owner activation (не блокирует disabled/test реализацию)

- [ ] 4.1 Владелец выбирает From/domain, публикует реальные DNS из Resend и получает verified.
- [ ] 4.2 Отдельные restricted sending key и HMAC secret, явный resend, config checks.
- [ ] 4.3 Отдельно авторизованный live-email receipt/confirm; никаких token/key в evidence.
- [ ] 4.4 Физический iPhone: Mail/Safari/installedPWA, expiry/logout и ordinary login после pendingcomplete.
