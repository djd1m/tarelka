# PWA research — primary sources checked 2026-12-09

Scope: installation, permission, delivery prerequisites and safe user journey. No competitor,
pricing or conversion research is included. Facts below are technical capabilities, not proof
that Tarelka already implements them or that a physical device was tested.

## Research method and provenance

GOAP goal: choose a feasible iPhone-first install/notification journey. Actions: inspect current
source → read official browser/platform documentation → separate capability from product policy
→ draft failure paths. Six pages were opened with the web tool and independently acquired via
`goap-research-ed25519/scripts/evidence_fetch.py::fetch_source_returning_body`; all returned200.
Private fetch records retain timestamp, final URL, byte length and sha256_body. Quote excerpts
were reconciled against captured HTML text. No issuer-signed/cryptographic truth or strict
Ed25519 fact-verifier result is claimed; signing was not needed for this technical design.
Apple Support guide URLs were inaccessible through the web tool and are not used as evidence.

## Findings

| ID | Finding and design consequence | Primary evidence | Confidence |
|---|---|---|---|
| R1 | iOS/iPadOS16.4 introduced Web Push for Home Screen web apps. On iPhone, put installation/open-from-icon before the notification enable step. | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/): “support for Web Push to Home Screen web apps” | high: platform documentation, checked today |
| R2 | Permission must follow direct interaction. iOS notifications use APNs; Apple Developer Program membership is not required for standards Web Push. OS Focus can affect presentation. | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) | high: capability; actual delivery not measured |
| R3 | Safari26 changed Home Screen behavior: sites open as web apps by default, with an Open as Web App choice. Instructions must allow OS-version differences instead of assuming one fixed screenshot. | [WebKit Safari26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): “By default, every website added to the Home Screen opens as a web app.” | high: released platform notes |
| R4 | requestPermission uses HTTPS and has granted/denied/default outcomes. Default is not permission; ask by explicit tap and respect denial. | [MDN permission](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requestPermission_static): “the request should be made in response to user interaction” | high: API documentation |
| R5 | Receiving Web Push needs an active service worker and a push subscription. The endpoint/key material is sensitive; these pieces are absent from current Tarelka source. | [MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API): “it has to have an active service worker” | high: API documentation plus local source audit |
| R6 | Service worker is not itself a universal installability prerequisite. beforeinstallprompt custom prompting is not supported on iOS. Keep Safari Share instructions separate from supported Android prompting. | [MDN installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable): “This is not supported on iOS.” | high: API/browser guide |
| R7 | PushSubscription exposes unsubscribe; application disable must also revoke server scheduling and binding, because browser permission and application preference are different states. | [MDN unsubscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription/unsubscribe) | API fact high; server revocation is proposed product architecture |

## Source audit

Base4a688ef: `apps/web/app/manifest.ts` includes name/short_name, standalone/start_url,
192/512 PNG icons; `layout.tsx` links manifest; next.config.mjs rewrites `/manifest.json`.
No service-worker registration/PushManager/Notification code was found under apps/web.
Existing cabinet notifications are partner-facing API records, not browser Web Push.
`middleware.ts` currently has connect-src self; any browser/provider networking and CSP changes
need actual integration tests, not a blanket wildcard. No CSP change is made by this plan.
`GET /api/v1/auth/me` exposes current free_trial view; historical remaining can be null.

## Unknowns / implementation prerequisites

Physical iPhone installation, cookie/session behavior between browser and standalone, actual
provider reachability from the Russian server, delivery timing/background restrictions, icon
appearance after OS masking, and logout/permission-revocation behavior need device/integration
checks. Telegram WebView capabilities are not assumed: provide external-browser instructions
without inventing a Telegram deep link that forcibly installs a PWA.

No retention uplift, install conversion or guaranteed delivery percentage is predicted. Proposed
meal times and anti-spam cadence are product choices, separately marked in cjm.md.
