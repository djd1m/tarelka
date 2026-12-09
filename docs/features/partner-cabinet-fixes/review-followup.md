# Independent follow-up: partner cabinet selected period

Reviewer family: codex
Reviewer: /root/partner_cabinet_review
Spec revision: sha256:0efb4aa823dee9f3171e86395be63834d9f5b1d79bbb2ab9f55131a1dcf340d3
Reviewed author correction: `4aab32a98ac73235b0ffa43aaa349b41ebfd96d0`, based on `29f7e63276b7f239a3fbc24ee67084a857ce0797`.
Independent checkout correction: `ce6a4af` (cherry-pick onto original report commit `81ecb82dcdcb583dd5a42eeb89db57646e9098d1`).
Date: 2026-12-09.
Verdict: **P2 closed; AC5 met. READY for root's combined integration/release checks.** No outstanding concrete P1/P2 from the original review or this bounded repair review. Deployment acceptance and final production HTTPS smoke remain root's gates.

## Exact repair assessment

The correction changes one runtime file, `apps/web/app/cabinet/page.tsx`, plus the focused browser regression and completion evidence. Compared with original reviewed source, backend, schema/migrations and shared contract are unchanged. Compared with author4aab32a, the independent checkout's only tracked difference before this follow-up report is the preserved original review-report. The original report remains byte-for-byte unchanged and records the originally failed revision; this follow-up supersedes only its open AC5/P2 verdict.

The selected window ref updates synchronously in onWindow. Refresh reads this current ref after awaiting own-partner loading, so day/all survives focus, storage and visibility listeners without a stale effect closure. Each dashboard success/error requires current actor generation, latest monotonically increasing request sequence and current selected window. The request sequence rejects obsolete same-window responses after all→day→all; the existing generation still rejects the prior account's responses. Clearing panels also invalidates the dashboard sequence. No product code was written by the reviewer.

## Independent execution

Built dependencies and web production artifact in this independent checkout with Node22 PATH, using `npm run build --workspace @n4/shared --workspace @n4/db` and `npm run build --workspace @n4/web`: both exit0. Browser used this own newly built artifact, not the old author artifact. `own-build-binding.json` records **97 tracked web/shared/source/config/lock hashes**, BUILD_ID `MdmWpj5Z6B7RyTY4YPzta` and cabinet server-bundle SHA256 `473234bc30f93a5f36f8830d059809054b5f5fdac4533f324cd213508ecdf53a`. Product source matches author4aab32a; no symlink to another checkout's build was used.

Two sequential actual-browser/source-Fastify/PostgreSQL checks passed on both **1280×900 and390×844**, using the existing authorized isolated n4_test at loopback32774, synthetic fixtures and no outbound sender/provider:

1. Independently inspected and executed the new `partner-cabinet-period.mjs` regression, copied only to add own PID/cwd/port cleanup metadata. Fixture A day20/week30/all40 and B all2 makes stale data observable. PASS for day focus, all focus/storage/visibility, delayed day20 versus all40, delayed old all40 versus latest all45 after all→day→all, and delayed actor A45 versus B2 with all selected. Both displayed value and selected control are asserted after released responses settle; recorded actual API request/count pairs match each window and actor. The extra five old events distinguish the ABA case from an accidentally passing same-window response.
2. Re-ran the original independent day20/week30 reproduction with corrected expectations and a response barrier. After blur/focus, **day stays highlighted, displayed visits remain20, and actual API window is day** on both viewport sizes. Independently added the same assertions for day storage and visibility listeners. PASS; visible day conversion remains insufficient_data(20,30). Mobile screenshot visually inspected.

Commands use `node --import <private deny-network.mjs> --import tsx tests/browser/review-fix-period.mjs` and `... review-fix-original-repro.mjs` with distinct fresh PARTNER_BROWSER_OUTPUT directories. These are test harness copies preserved privately after checkout cleanup. `period.log` and `original-repro.log` each exit0. No broad repeat of the unchanged17 PG tests or nine already accepted criteria was needed. Original evidence, author fix logs and author artifacts were not modified.

## Spec conformance

| Criterion | Verdict | Evidence |
|-----------|---------|----------|
| AC-partner-cabinet-fixes-1 | met | Original independent report evidence retained; repair does not alter link/copy code. |
| AC-partner-cabinet-fixes-2 | met | Original independent ownership/privacy/admission evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-3 | met | Original real-PG prospective deeplink evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-4 | met | Original real-PG first-install/retry/rollback evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-5 | met | Fresh own production build and actual API/browser reproduce former day20/week30 issue as corrected; day/all selected values survive refresh and delayed/ABA responses on desktop/mobile. Original server semantics/threshold evidence retained. |
| AC-partner-cabinet-fixes-6 | met | Original full-ledger oracle and safe sums evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-7 | met | Original lossless205-row and stale history evidence retained; new actual same-window delayed-A dashboard after B switch independently passes. |
| AC-partner-cabinet-fixes-8 | met | Original account-wide A retention evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-9 | met | Original none/review/unknown-net evidence retained; backend unchanged. |
| AC-partner-cabinet-fixes-10 | met | Original concurrent/dedup/rollback/self/legacy/migration/FK evidence retained; backend/schema unchanged. |

## Exact hashes and evidence boundary

| Input/artifact | SHA256 |
|---|---|
| apps/web/app/cabinet/page.tsx | 0cd39cada82d974aa18f7cd0fc1d75d495cda609d127ad2d4eef87302d5ce649 |
| tests/browser/partner-cabinet-period.mjs | e99aee8b77da1457f90019850d919b0b1193911a361d87c4ed2c576ceb7123f0 |
| Preserved review-report.md | b294eb5b9804d29e2e20063601642540129cc2b24cb61bfe97d21c13ff2dab6b |
| own-build-binding.json | e9f1e152b9272b624b7cbb26cfeccdc477af3e3db4442e73a34261e7b58c4509 |
| period/results.json | 0b86f18abd598d22a9398ddecc128f064dce5a86cbdb95025aae37762aba4677 |
| original-repro/results.json | 2770c45d203a8f6bf7ed2b7f08a6b3f5fa5f77e4d7ad8ca52edbf4cd862e319b |

Fresh private evidence: `/var/lib/tarelka/four-features-20261209/partner-cabinet-fixes/review-fix/`, containing build logs, both harness copies, result/request histories, original-repro-fixed JSON and screenshots, owned-process/awaited-cleanup records and verified-cleanup.json. Both own Next PIDs are absent and both assigned loopback ports refuse connections after finally cleanup. Browser contexts and DB connections were closed. Source hash and cleanup verification passed; temporary reviewer test files were removed before report commit.

Production CSP was retained. Browser transport forwards actual responses from source Fastify and PostgreSQL; it does not fabricate response bodies. Focus/storage events were dispatched in the browser; visibility state was explicitly injected to exercise that listener. This verifies handler behavior and races, not OS suspension, physical mobile lifecycle or deployed-network acceptance. No external payments, payouts, messages, DNS, pushes, deployment or new agents were used. This is a bounded follow-up of the demonstrated defect; the root still performs combined integration and final authorized production HTTPS smoke.
