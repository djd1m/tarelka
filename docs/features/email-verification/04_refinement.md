# Подтверждение почты — Refinement

Стадия PLAN; ниже обязательные проверки реализации, а не уже зелёные результаты.
Необходимы реальный изолированный PostgreSQL и synthetic mail capture; никаких live писем/DNS.

## Threat model и порядок операций

| Угроза | Контроль | Обязательное отрицательное доказательство |
|---|---|---|
| Pending выдаётся за созданный account | отдельная pending таблица,202 отдельный UI outcome | после register account/bind/diary/budget неизменны; login pending не проходит |
| Disabled оставляет account/новую identity | config refusal до мутаций/KDF | сравнить account/pending/session/budget до/после register 503 |
| Чужая почта в send | email только DB текущего account | подставленный email/account_id strict422, provider recipient всё равно не выбирается клиентом |
| Stolen token становится magic login | existing needs same account; pending needs issuing cookie либо original password | foreign anonymous token-only=>428, account не создан; authenticated wrong context=>409/410 |
| Предварительный захват почты | active-email UNIQUE, immutable pending proof + latest-token invalidation | concurrent pending/register/confirm создаёт <=1 account; stale hash/proof не принимается |
| Logout→login оживляет письмо | permanent used_at при detach/rebind в общем helper | после logout+relogin старый token410; email и TG rebind оба проверены |
| TOCTOU/session reassignment | lockScanBudget FIRST, subject→sessions→tokens; recheck after locks | real concurrent confirm/logout/rebind/erase; ни deadlock, ни некорректный verified |
| Двойной consume/new account | conditional one-row UPDATE+uniqueINSERT+link одна TX | 20 concurrent attempts, один account/consume/merge, used-budget не уменьшается |
| Mail flood/multi-process bypass | DB admission+capacity advisory locks | 20 параллельных send через >=2 pools, один/email60s и5/30/5 hourly |
| Token через referrer/analytics/cache | fixed fragment stripped sync, no-store/no-referrer, no analytics/SW | marker token отсутствует в requests URL/referrer/storage/cache/logs, html headers проверены |
| Open redirect/HTML/header/SQL injection | fixed two paths, return/settings; escaped HTML, parameterizedSQL, CRLF check | //evil, javascript:, backslash/encodedreturn, SQL/XSS token/from/subject fixtures rejected |
| Переполненный provider body/hang | timeout8s/abort/body16KiB/concurrency4 | malformed/oversize/never-ending responses=>unknown, slot освобождён, нет locked connection |
| Ложная успешная доставка | accepted only valid2xx id, no guaranteed delivery copy | timeout/failed/outcomeDBfailure не показывают «отправлено»/«регистрация завершена» |
| Секреты в shared services | API env-reader и compose-only injection | web bundle/recognizer compose env не содержат key/HMAC; no client network to Resend |
| Личная информация после erase | immediate token delete, verifiedNULL; pending TTL24h | snapshots удалены, late provider callback0rows, identity не воскрешается |

## Конкурентные тесты на PostgreSQL

Тесты с независимыми connections/barriers, не последовательные вызовы и не mocked SQL.
Пять повторений каждого значимого race на точном implementation commit; намеренные задержки делают
окно воспроизводимым. Удалять только отдельный test compose/db, никогда production `n4-tarelka`.

1. Existing token20 concurrent confirms → ровно1 success, остальные410; verified только accountA,
   бюджет до/после равен, нет новых session/account. Fail after consume before account update → rollback.
2. Pending token20 concurrent completes в same issuing cookie → ровно1 account/link, один verified,
   pending удалён, budget.used суммы прежних известных бюджетов, limit10 unchanged; failure afterINSERT
   before link → rollback account/consume целиком. Foreign context with password тот же результат.
3. Consume vs resend: любое сериализованное завершение допускается, но старый token после commit
   replacement не проходит; KDF на старом pending hash не подтверждает заменённый pending.
4. Confirm vs issuing logout/rebind(email+TG)/erase: если confirm commit первым, последующее erase
   очищает его поле/токены; если revocation первым, confirm отказывает. После logout+samecookie login
   token всё равно410. Consuming-only logout не отзывает письмо другой issuing session.
5. Pending complete vs existing active-email creation/another pending replacement: partial unique index
   исключает две активные identity, проигравшая TX не consumes и не переносит diary/budget.
6. Admission:20 запросов на одинemail/несколькоIP через2pools →1 в60s; затем контролируем DB-clock
   timestamps для hourly boundary 5/30/5. Limit29/30 и4/5 тестировать конкурентно, не ожиданием часа.
7. Capacity9999→20 concurrent attempts: максимум10000 rows каждой capped таблицы (pending тоже),
   no provider for refused. Cleanup batching100+active preservation, cleanup vs consume/revoke no deadlock.
8. Pending fromPWA + foreignSafari cookie: безpassword428 неconsume; correctpassword создаётaccount
   и связывает толькоSafari; PWA anonymous до обычногоlogin, затем прежняя квота объединяется как раньше.

## Unit/API/browser слои

- Unit: config matrix absent/empty/unknown/valid mode; каждый required resend field отдельно; NODE_ENV
  production+test запрещён; reserved test domains exact/subdomain границы; fixedorigin/path/return.
- Adapter injected fetch: 2xx validid/emptyid/controlid/oversize/invalidJSON/non2xx/redirect/hang/network;
  idempotency key rowuuid, max4 active, finally releases; synthetic capture never network.
- Fastify inject через реальные hooks: rate до malformedbody, Origin before parse, strict4096 JSON,
  missing/null/foreign origin,404/401/410/413/429/503 no-store headers, no token/pass in loggedobjects.
- Browser with capture: register202 check-mail без successfulaccount; tokenfragment stripped before first
  fetch; samecookie+foreigncontext, passwordrequired/rejected, offline/resend/expired/StrictMode doublemount;
  refresh me afterlogin/confirm/focus/visibility, temporaryme503 не превращается в false success.
- Regression: legacy emailunverified login works; Telegram flow и anonymous scan/diary/consent прежние;
  старые emailNULL/verifiedNULL, no grandfather. Disabledbutton doesn't remove legacylogin choice.
- Visual accessibility:320/375/1280px,44px targets, visiblefocus, status announced, loading/failed states
  exit/retry, no forced Telegram or hiding anonymous continuation.

## Проверки безопасности должны уметь упасть

При введении source/config/cache guard записать контрольный зелёный и локально внедрённый дефект,
красный результат и restore hash. Минимальные мутации: убрать session-owner predicate;
убрать used_at predicate; заменить sameorigin проверку allow-all; вынести accepted UI на любой2xx;
добавить token вlocalStorage; зарегистрировать raw token logger; вpending вернуть201 доconsume.
Мутации не коммитятся; receipt показывает названный test и red/green, не просто число тестов.

## Границы доказательства

Поставщик/почтовый клиент могут задержать письмо. unknown не отменяет его пригодности доexpiry.
Без durable outbox raw token после crash не восстанавливается: пользователь повторяет по лимиту,
старое письмо после replacement недействительно. Provider success не mailbox delivery.
Исходная issuing cookie может быть потеряна браузером, но server-session lifetime здесь не добавляется;
повторная регистрация/новое письмо создаёт исправимый путь вместо бесконечного consume.
Для pending: no account untilproof; забытый пароль на этапе pending решается новой регистрацией
(послеcooldown), не passwordreset существующего аккаунта. Deleted legacy email может регистрироваться
как новый по прежнему partial index, verified не наследуется, trialbudget прежних известныхсессий не пополняется.

Реальный iPhone ещё не проверен: Safari + Mail + installed PWA, разные cookie contexts, offline/reload,
issuing logout, повторное открытие письма и обычный login после foreign pending completion нужны отдельно.
Desktop/WebKit emulation проверяет client logic, не доказывает физический iPhone handoff.
