# Web continuation, diary and Mini App migration — 2026-12-09

Published to https://тарелка.site/ (ASCII host xn--80aaoue2am.site).

Browser Telegram success returns to capture in the same tab. Settings shares the existing account state, suppresses redundant login controls after authentication, and offers continuation/diary navigation. Late Telegram callbacks are invalidated on unmount and an in-flight completion is aborted, preserving an email login completed in the meantime.

The default Telegram chat menu pointed at the previous hostname. Its URL now uses the current HTTPS origin. A targeted menu refresh for the active owner's private chat uses the distinguishable caption “Тарелка.site”; readback confirms the new URL. BotFather Login Widget origins are a separate setting. Existing message buttons or a cached old window can still retain an earlier address; use the current menu button. Bot identity was checked; no messages were sent.

The home navigation and camera notice were reduced from about 148px combined height to 77px on the checked mobile layouts. Navigation is horizontal, the short camera notice sits above capture controls without overlap, and navigation/gallery tap areas remain at least 44px.

Diary date requests now cancel/retire previous work, including late JSON, errors and stale401 recovery. A calendar picker allows direct date selection. Empty-state guidance explains explicit “в дневник” confirmation: photographs in S3 do not themselves create dated PostgreSQL diary records. Existing consent is preserved; no automatic diary insertion or guessed account merge is performed.

Authenticated uploads now persist account ownership. Result and photo reads and diary confirmation work for another session of the same active account; foreign/inactive ownership returns404 before storage access. Migration016 repairs only missing recognition ownership from an already-linked active session. It was applied with API and worker stopped after a private backup, then verified with zero linked unowned recognitions before restarting the release. No diary or consent fields were changed.

The upload transaction rechecks and locks account then session after storage PUT, preventing insertion under stale/erased account binding. Erasure retains recognition/photo ownership through failed original/normalized purges, handles legacy linked NULL ownership, and follows logged-out original devices through the durable recognition link. Related analytics links are removed before recognition deletion. Failed purges remain retryable; explicitly foreign ownership and unrelated anonymous activity are preserved. Private retained results are hidden while their owner is erasing.

## Verification

- 817 unit checks passed, two existing skips; TypeScript and ESLint passed.
- 65 integration checks passed on isolated PostgreSQL with synthetic/fake object storage. Coverage includes real upload/ownership, same-account reads/photo/consent/diary save, foreign404 before presigning, paused PUT versus erasure/login, purge interruption after original-device logout, analytics anonymization, migration scope, legacy and browser Telegram, email, parallel login and diary day reads. Storage mocks verify calls/state; this run does not claim deletion testing against real user S3 objects.
- Public frontend checked in Chromium and WebKit with actual production CSP: same-tab continuation, stale-callback suppression, email/logout interaction, date race/calendar/empty-state behavior, 320/375px layouts, native gallery selection including same-file retry, upload/error feedback and shutter fallback. Synthetic API fixtures avoid user authentication or paid recognition.
- Separate read-only stored-data contract check confirmed that saved dated rows produce the expected frontend entry counts without logging food content or identifiers.
- Docker builds and post-release health passed. Production API, recognizer and web use web-diary-final-20261209 tags; private backups/receipts remain outside Git. Existing payment and model-provider configuration was preserved.

Limit: cross-device correction, sharing and Lenta actions still require the original session. This release adds cross-device result/photo reads and diary confirmation, not all actions. Physical iPhone behavior is not established by WebKit emulation alone.


## Approved result composition and public share captions

The live native result surface now follows the approved rendered share-card composition: large photograph, brand badge, calorie/macro glass panels and ingredient tiles. Portion/source controls remain available through native details, and conflict/diary/share/shopping handlers are preserved. The star uses immutable per-100g or complete weighted source snapshots, including ties and unknown-ranking suppression; no numerical calorie-density label is shown.

The public share HTML no longer repeats the name/source/brand already present inside its JPEG. Useful escaped alt text, page/Open Graph metadata, revocation/no-store and the image route remain intact. The supplied Group4 image is privately retained as a future reference, not published as a new asset or silently substituted for the approved existing card.

825 unit checks (two pre-existing skips), six result rendering checks, TypeScript, ESLint and Docker build passed. Local Chromium/WebKit covered ten result scenarios across1/3/5 ingredients and320/375/1280px, including edit/conflict/share/order/diary interactions. Public production checks covered Chromium cases and representative WebKit3/5-item cases with real CSP and synthetic API fixtures; the many fresh browser contexts hit the existing120GET/min proxy limit, so additional isolated checks were rate-limited rather than reported as application failures. The shared URL was separately verified HTTP200 with exactly one image, no repeated visible caption block, meaningful metadata and no-store.

Current web release: result-layout-20261209; API/recognizer remain web-diary-final-20261209. The new dark Diary styling is a docs-only prototype in docs/mockups/diary-dark-2026-12-09/, awaiting owner approval; its mock photo data is synthetic.
