## ADDED Requirements

### Requirement: Frozen receipted checkout

The system SHALL create one durable checkout snapshot with explicit billing receipt contact and owner-selected Yoo receipt profile before external payment creation. It SHALL retain exact provider/environment/merchant identity and frozen offer inputs, validated return_url and complete provider UTF-8 request bytes across retries regardless of current APP_ORIGIN/price/profile, refuse changed requests, reuse a known provider ID by GET and stop ambiguous unbound creation after23hours.

#### Scenario: Telegram billing contact without auth mutation

- **GIVEN** an active Telegram account with no account email and an explicit valid confirmed billing contact
- **WHEN** same-key and different-key checkout requests race
- **THEN** only one open checkout/payment is created and recipient is immutable, without account creation, merge, login-email or recovery change

#### Scenario: Bounded ambiguous recovery

- **GIVEN** an unbound create whose outcome is unknown and whose frozen deadline has elapsed
- **WHEN** checkout is retried
- **THEN** it requires review and issues no new provider POST; a known provider ID is fetched instead

#### Scenario: Completed checkout response

- **GIVEN** a verified paid/canceled/needs_review/unconfirmed purchase rather than a pending confirmation form
- **WHEN** checkout is recovered
- **THEN** HTTP200 returns the exact payment_state with redirect_url=null; only HTTP201 pending returns a non-null safe redirect_url

### Requirement: Verified purchase and separate fiscal state

The system SHALL verify callback source and remote shop/test/order/amount against persisted intent before event claim, grant access once, preserve immutable first-paid partner decision and return only the authenticated owner's exact purchase state. Fiscal registration SHALL be separate from payment success and mailbox delivery.

#### Scenario: Forged then genuine callback

- **GIVEN** a callback with wrong merchant or environment followed by a valid callback for the same object
- **WHEN** verification and local application run
- **THEN** the forged callback claims no dedup key and the valid one grants at most once; missing provider fee creates no fabricated commission

### Requirement: Exact refunds and bounded manual resolution

The system SHALL persist distinct verified refund IDs/amounts, classify cumulative partial/full, hold review and avoid automatic full revocation/clawback. Owner resolution SHALL be authenticated, audited, idempotent and bound to the exact refund-set version, with cumulative clawback bounded by original accrual and safe explicit access decisions. Contested affected commissions SHALL be withheld from payout availability without deleting financial history.

#### Scenario: Partial followed by full

- **GIVEN** refunds100and200minor against a1000minor purchase, including duplicate and reordered callbacks
- **WHEN** they are applied
- **THEN** total300is partial without automatic expiry/full clawback; a later700changes state to full and reopens versioned review exactly once

#### Scenario: Resolution races with payout

- **GIVEN** an unresolved affected accrual and a matching owner resolution competing with a payout
- **WHEN** PostgreSQL serializes the affected partner operations
- **THEN** contested remainder cannot be paid, stale versions have no effect and cumulative clawback cannot exceed original accrual

### Requirement: Honest manual renewal and erasure

The system SHALL require explicit manual repayment after paid expiry and create no payment from background maintenance or page reads. It SHALL show evidence-based exact-intent and fake/unknown outcome states, scrub durable billing contact/request bytes/fingerprint on erasure and prevent late callbacks from restoring erased contact/access.

#### Scenario: Expired status does not block repayment

- **GIVEN** an expired paid period still labeled active
- **WHEN** the authenticated user explicitly confirms a new checkout
- **THEN** manual repayment is permitted; a page open or maintenance tick creates zero payments

### Requirement: Causal dispatch admission

The actual sender SHALL re-read active account, non-scrubbed bytes and epoch/generation under account-first locks. Admission commit SHALL be the causal boundary: erase-first cancels unadmitted retries and yields0POST; admission-first permits one already-authorized attempt within its original single-use<=5s budget. No durable contact/access restoration or provider recall SHALL be claimed.

#### Scenario: Erase wins before sender admission

- **GIVEN** an intent committed or ambiguous retry paused before final sender admission
- **WHEN** erase commits first and sender resumes with cached old contact or generation
- **THEN** its locked admission refuses,0 provider POST occurs and durable receipt/contact/fingerprint stay scrubbed

#### Scenario: Earlier admission has bounded residual

- **GIVEN** the actual sender committed its valid account-locked admission before erase
- **WHEN** erase commits before physical invoke or while transport is in flight
- **THEN** at most that single original-budget attempt may invoke/finish, no new admission or durable contact/access restoration occurs, and a token resumed beyond its original deadline or reused/superseded cannot dispatch

#### Scenario: Erasure overlaps external create

- **GIVEN** a provider create response arrives after account erasure has scrubbed receipt contact
- **WHEN** local binding or callback application resumes
- **THEN** financial tombstone evidence may be retained, but contact and paid access are not restored

### Requirement: Byte-capped provider transport

The system SHALL bound raw provider response reads to65536 bytes before decode and enforce one<=5s monotonic deadline through fetch and complete body consumption, sharing the original POST admission budget. It SHALL cancel/abort overflow, stall, redirect or non-JSON/invalid UTF-8 and SHALL NOT trust Content-Length or JS string length as the byte cap.

#### Scenario: Chunked multibyte overflow or stalled body

- **GIVEN** an absent/falsely small Content-Length and chunked multibyte response exceeding65536raw bytes, or headers followed by a stalled body
- **WHEN** the actual adapter reads the stream
- **THEN** the byte/deadline boundary cancels without unbounded buffering or a new timer, and reports unavailable/unknown without asserting no charge
