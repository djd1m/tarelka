# QE: Lenta shopping

QE-VERDICT: A

Reference mode; independent Codex agents, no cross-family review claimed. Installed Node
review-convergence gate was used; native dz CLI is unavailable in this repository layout.

## Проверки

- Full unit: 756/756, 83 files, zero skipped; FDC provenance fixture supplied.
- Isolated PostgreSQL HTTP integration: 15/15; dedicated n4_test database/container.
- Full TypeScript and ESLint PASS; API and web production Docker builds PASS.
- Independent qe-primary reran 104 focused unit + 15 integration: PASS, no new material findings.
- Independent legal content review plus mechanical JSON/DOCX/source reconstruction:
  82/68 paragraphs, matching hashes, diary consent unchanged.
- Live MCP returned real stores and cheese/crispbread/fat products; no profile token needed.
- Production Playwright mobile journey completed all three API actions with HTTP200,
  explicit store/SKU choices and a real lenta.com basket share link. Zero page errors;
  widths 320/375/430 have no horizontal overflow. No checkout/payment performed.
- Synthetic owned session/scan deleted after verification; recognition nutrition unchanged,
  no diary/card artifacts created. Existing public card and legal pages HTTP200;
  downloaded legal DOCX hashes match repository bytes.

## ADR fitness and acceptance

| Requirement | Evidence | Status |
|---|---|---|
| FR-1 | result CTA/UI tests + mobile browser journey | PASS |
| FR-2 | PostgreSQL foreign/device/account/state cases | PASS |
| FR-3 | real address resolver + no address persistence/log tests | PASS |
| FR-4 | adapter payload allowlist + legal parity/independent review | PASS |
| FR-5 | actual catalogue/details, explicit SKU/skips + quote tests | PASS |
| FR-6 | piece/weighted quantum and aggregate duplicate SKU tests | PASS |
| FR-7 | official cart-link tool + safe exact-host URL + real basket link | PASS |
| FR-8 | expired/conflicting/unknown operation and UI error tests | PASS |
| NFR-1 | body/deadline/redirect/abort/privacy tests | PASS |
| NFR-2 | full unit, isolated integration, unchanged nutrition and diary/share tests | PASS |

ADR-001 Confirmation 1: lenta-mcp unit29; Confirmation2: service42 and PG15;
Confirmation3: UI33. All PASS. A preliminary independent review found queued requests
surviving a failed details task; finally now aborts the shared budget, and a six-SKU
regression proves queued requests never dispatch. Formal qe-primary verified that fix.

## Findings ledger

| Finding | Severity | Status | Round | Author | Title |
|---------|----------|--------|-------|--------|-------|
| LENTA-QE-01 | MEDIUM | fixed | 1 | codex | Abort queued catalogue work when a details task exits early |

## Operational limits

Drafts last15minutes and disappear on API restart. Current deployment uses one API
process; no durable exactly-once claim. Lenta rechecks address/store/availability/price
before checkout. Product choice remains explicit; the shopping flow makes no model calls.
Runtime evidence is private under .runtime and /etc/tarelka; credentials are not committed.

## Review convergence

Initial independent QE snapshot4648cfc closed with no unresolved conditions. Completion-checkbox delta independently verified; final snapshot017962363889e0e5710eff49670a513595f3776bdaff3ce7644f3208e18abe30 closed with no unresolved conditions.
Native CLI ledger recording is attempted separately; unavailable infrastructure is named,
not replaced with an invented receipt.

Ledger attempt: installed harness CLI exited1 before dispatch: `ERR_MODULE_NOT_FOUND`
for `@dzhechkov/harness-core`. No ledger writer receipt was produced.
