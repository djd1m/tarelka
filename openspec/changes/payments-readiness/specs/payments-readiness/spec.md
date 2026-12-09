## ADDED Requirements

### Requirement: Frozen receipted checkout

The system SHALL create one durable checkout snapshot with explicit billing receipt contact and owner-selected Yoo receipt profile before external payment creation. It SHALL retain exact provider/environment/merchant identity and frozen offer inputs across retries, refuse changed requests, reuse a known provider ID by GET and stop ambiguous unbound creation after23hours.

#### Scenario: Telegram billing contact without auth mutation

- **GIVEN** an active Telegram account with no account email and an explicit valid confirmed billing contact
- **WHEN** same-key and different-key checkout requests race
- **THEN** only one open checkout/payment is created and recipient is immutable, without account creation, merge, login-email or recovery change

#### Scenario: Bounded ambiguous recovery

- **GIVEN** an unbound create whose outcome is unknown and whose frozen deadline has elapsed
- **WHEN** checkout is retried
- **THEN** it requires review and issues no new provider POST; a known provider ID is fetched instead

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

The system SHALL require explicit manual repayment after paid expiry and create no payment from background maintenance or page reads. It SHALL show evidence-based exact-intent and fake/unknown outcome states, scrub billing contact on erasure and prevent late callbacks from restoring erased contact/access.

#### Scenario: Expired status does not block repayment

- **GIVEN** an expired paid period still labeled active
- **WHEN** the authenticated user explicitly confirms a new checkout
- **THEN** manual repayment is permitted; a page open or maintenance tick creates zero payments

#### Scenario: Erasure overlaps external create

- **GIVEN** a provider create response arrives after account erasure has scrubbed receipt contact
- **WHEN** local binding or callback application resumes
- **THEN** financial tombstone evidence may be retained, but contact and paid access are not restored
