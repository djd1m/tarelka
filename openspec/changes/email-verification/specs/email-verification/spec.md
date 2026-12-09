## ADDED Requirements

### Requirement: Mandatory registration waits for email proof

The system SHALL treat a new email registration as a pending challenge and SHALL create no account,
account binding, diary migration or budget merge before explicit confirmation. Disabled mail SHALL
reject new registration before any identity or pending mutation. Registration202 SHALL never mean
completed registration. Traces: FR-email-verification-1, FR-email-verification-11; AC-email-verification-1.

#### Scenario: Mail disabled

- **GIVEN** explicit disabled mail and an existing anonymous cookie
- **WHEN** a valid new email registration is submitted
- **THEN** the API returns503 email_unavailable and account/pending/session/budget remain unchanged
- **AND** existing email/TG login and anonymous use remain available

#### Scenario: Same issuing cookie completes registration

- **GIVEN** accepted pending registration and the still-anonymous original issuing session
- **WHEN** its valid unspent token is explicitly confirmed in that session
- **THEN** one transaction consumes the token, creates the verified account and links current session
- **AND** existing Free usage is retained and pending data removed

#### Scenario: Different cookie context needs original password

- **GIVEN** a pending token opened in a different anonymous Safari session
- **WHEN** confirmation is attempted without the original registration password
- **THEN** the API returns428 registration_password_required and creates no account/binding
- **AND** token plus correct original password may complete in the current session only
- **AND** the original PWA remains anonymous until ordinary account login

#### Scenario: Pending login and competing registrations

- **GIVEN** a pending registration or competing confirmation requests for the same normalized email
- **WHEN** ordinary login or concurrent completion runs
- **THEN** pending alone never grants login and the unique active email constraint permits at most one account
- **AND** any losing transaction rolls back consume, binding and budget effects

### Requirement: Preserve existing authentication and separate verification state

The system SHALL keep legacy email/TG/anonymous access and SHALL represent verification separately
using nullable email_verified_at without inferred grandfather verification or new feature/payment gates.
Traces: FR-email-verification-1, NFR-email-verification-1; AC-email-verification-7.

#### Scenario: Legacy account is unverified

- **GIVEN** an existing email account without an observed verification event
- **WHEN** migration and password/TG login occur
- **THEN** verified remainsfalse, login remains available and me reports the actual server state
- **AND** matching claimed emails cause no merge, quota refill or diary ownership change

### Requirement: Authenticated legacy confirmation is single use and same account

The system SHALL issue32-byte random digest-only24h tokens and require current sameaccount auth,
unchanged email, active account and continuing issuing-session association for existing-account confirm.
Consume and verified update SHALL be atomic. Traces: FR-email-verification-2,FR-email-verification-3;
AC-email-verification-2,AC-email-verification-3.

#### Scenario: Concurrent consume

- **GIVEN** one valid existing-account token and20 simultaneous confirmations
- **WHEN** the database serializes conditional consumes
- **THEN** exactly one confirmation commits and other requests return generic410
- **AND** no new session/account/free budget is created

#### Scenario: Wrong owner replay or expiry

- **GIVEN** missing login, another account, expired, used or replaced token
- **WHEN** confirmation is submitted
- **THEN** missing auth returns401 and invalid ownership/token returns generic410
- **AND** no email address or account existence is disclosed

### Requirement: Revocation is permanent across session rebinding

The system SHALL invalidate issuing-session tokens atomically on logout/rebind and SHALL immediately
delete account tokens and clear verified on erase_all. Consent withdrawal alone SHALL preserve auth.
Traces: FR-email-verification-4; AC-email-verification-9.

#### Scenario: Logout then login with the same cookie

- **GIVEN** a token issued before logout or email/TG session rebinding
- **WHEN** the same device cookie later logs in again and presents that token
- **THEN** the old token stays invalid and cannot restore authority

#### Scenario: Erasure races confirmation

- **GIVEN** concurrent erase_all and confirm
- **WHEN** subject/session/token locks serialize operations
- **THEN** either confirmation precedes erasure cleanup or confirmation is refused
- **AND** no verified field or personal token snapshot survives committed erasure initiation

### Requirement: Sending admission and storage remain bounded

The system SHALL enforce cooldown60s,5/email/hour,30/IP-prefix/hour and5/pair/hour atomically in
PostgreSQL, with10000-row capacities and bounded100-row cleanup batches. Traces:
FR-email-verification-5,NFR-email-verification-2; AC-email-verification-5.

#### Scenario: Multiple API processes request the same email

- **GIVEN** parallel requests through independent database pools
- **WHEN** admission runs for the same normalized email within60seconds
- **THEN** at most one admitted send occurs and rejected requests cause no provider call
- **AND** hourly and capacity boundaries remain enforced under concurrency

### Requirement: Resend delivery reports evidence honestly

The system SHALL use API-only fixed Resend HTTPS outside database transactions with8s timeout,
16KiB response bound,4inflight/process and accepted/failed/unknown outcomes. Only valid2xx id SHALL
mean accepted, never guaranteed mailbox delivery. Traces: FR-email-verification-6; AC-email-verification-4.

#### Scenario: Provider is unavailable or ambiguous

- **GIVEN** timeout, malformed2xx, non2xx, network failure or outcome-write failure
- **WHEN** a send attempt completes or loses its result
- **THEN** UI states failure or unconfirmed sending and never confirms registration/email
- **AND** retry consumes admission only after limits allow and no database lock spans network

### Requirement: Configuration is explicit and API only

The system SHALL accept only N4_MAIL_MODE disabled|test|resend, require canonical sender/Resend/HMAC
fields for resend, forbid production test mode and expose no key to web/recognizer. Traces:
FR-email-verification-9; AC-email-verification-10.

#### Scenario: Disabled test and invalid configuration

- **GIVEN** missing/empty/unknown mode, disabled, or test in production
- **WHEN** config is loaded and send is attempted
- **THEN** invalid modes refuse startup, disabled send returns503 without token issuance
- **AND** test requires NODE_ENV=test and synthetic injected capture with zero external mail

### Requirement: Browser links and PWA transitions preserve authorization

The system SHALL use fixed internal fragment links, synchronously clear fragment before async work,
keep token only in memory, require explicit confirm and continue only to/settings. Different cookie
contexts SHALL use the specified existing-login or pending-password proof. Traces:
FR-email-verification-7,FR-email-verification-8; AC-email-verification-6,AC-email-verification-8.

#### Scenario: Mail opens outside the installed PWA

- **GIVEN** a link opened in Safari with a different cookie context
- **WHEN** the user performs the required login or original registration password proof
- **THEN** only the authorized account/current session changes and the PWA refreshes me on return
- **AND** pending foreign-context completion requires ordinary login in the original PWA
- **AND** lost/revoked issuing authority offers new issuance rather than infinite retry

#### Scenario: Malicious return fragment and reload

- **GIVEN** a token fragment and an external or executable return value
- **WHEN** the page bootstraps or reloads
- **THEN** fragment is cleared before the first asynchronous request and no token enters storage or analytics
- **AND** continuation stays internal and reload offers reopening the email if in-memory token was lost

### Requirement: Boundaries cache and logs exclude verification secrets

The system SHALL apply onRequest rate limit before parsing, exact Origin validation, strict4096-byte
JSON and no-store/no-referrer to the auth surface and failures. Tokens/passwords/cookies/provider bodies
SHALL NOT be logged, cached or included in analytics/bundles. Traces:
FR-email-verification-10,NFR-email-verification-3; AC-email-verification-5,AC-email-verification-10.

#### Scenario: Blocked origin oversized body and secret markers

- **GIVEN** hostile/missing Origin, malformed/oversized JSON or marker secrets in input/provider response
- **WHEN** actual Fastify hooks and browser flows run
- **THEN** rejection occurs before protected mutations/network and errors retain private no-store headers
- **AND** marker secrets are absent from logs, cache, storage and client bundle
