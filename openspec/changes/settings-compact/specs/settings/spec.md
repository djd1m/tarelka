## ADDED Requirements

### Requirement: Compact single-path settings hierarchy

The settings page SHALL follow the reviewed compact hierarchy with one visible camera link, one diary link, an account row, one subscription row, one support row, one role-aware cabinet row and a privacy disclosure. Ready landing with disclosure closed SHALL have seven visible actions excluding shared footer, dialogs and service/error states.

#### Scenario: Seven examples of one layout

- **GIVEN** guest, login, register, Telegram, email, owner or partner synthetic example state
- **WHEN** the successful account state is ready and the landing is shown at 375 CSS px
- **THEN** camera and diary are visible once in the header and subscription/support/cabinet each have one route
- **AND** owner takes precedence in the single cabinet label while guest and ordinary user retain the programme path

### Requirement: Authoritative account loading and honest logout

The settings controller SHALL distinguish loading, validated ready account data and recoverable error. It SHALL NOT map failed HTTP/network/schema reads to guest, accept stale reads, or report successful logout before its checked request and account refresh confirm the result.

#### Scenario: Failed or stale account response

- **GIVEN** account read is pending, malformed, failed or superseded by a newer read
- **WHEN** settings handles its response
- **THEN** pending does not flash guest auth controls and failures show error with read retry
- **AND** stale responses cannot restore a previous account or role

#### Scenario: Device logout is checked

- **GIVEN** an authenticated user requests device logout
- **WHEN** logout fails or succeeds and account refresh confirms guest or fails
- **THEN** failures stay visible without false guest/success and pending prevents duplicate requests
- **AND** confirmed guest receives focus on sign-in without a promise of account deletion

### Requirement: Email-first accessible authentication dialog

The page SHALL place existing email login/register in a named modal dialog, with Telegram as secondary existing flow. It SHALL preserve validation, migration notices, nonce/configuration, error/429 handling and pending-operation ownership. Accepted credentials with failed account refresh SHALL offer read retry without automatic credential replay.

#### Scenario: Email success and post-login refresh failure

- **GIVEN** one login/register POST is accepted
- **WHEN** the following account read confirms authenticated or fails
- **THEN** confirmed success clears password, closes the modal and leaves success or diary migration notice visible
- **AND** failed refresh explicitly distinguishes accepted login from unavailable account data and retries only the read

#### Scenario: Existing Telegram flow and keyboard lifecycle

- **GIVEN** the auth dialog is opened in browser or Mini App context
- **WHEN** modes, Tab/Shift+Tab, Escape, close, Telegram cancellation or timeout are used
- **THEN** focus remains managed and returns to a meaningful trigger or replacement
- **AND** email remains primary, existing browser challenge/nonce/cleanup remains intact and root Mini App auto-login is preserved

### Requirement: Distinct safe privacy operations

The privacy disclosure SHALL keep withdrawal and account erasure separate, show their consequences after expansion and in confirmation, focus Cancel initially, and send no mutation before explicit final confirmation. Withdrawal SHALL explain immediate card closure with diary retained; erasure SHALL explain irreversibility and 72-hour deletion. Guests SHALL receive an account-login explanation without enabled anonymous deletion.

#### Scenario: Cancel or guest cannot mutate

- **GIVEN** a user opens privacy and a guest lacks an authenticated linked account
- **WHEN** a confirmation is cancelled or dismissed with Escape, or guest reviews the section
- **THEN** no DELETE is sent, focus returns after cancellation and the guest sees the login requirement
- **AND** neither state claims anonymous data erasure or completed deletion

#### Scenario: Confirmed operations report real outcomes

- **GIVEN** an authenticated user confirms withdrawal or erasure
- **WHEN** the existing DELETE endpoint receives confirm true with the selected scope
- **THEN** only one request is sent while pending and pending/result stays visible outside collapsed details
- **AND** success, network/5xx, unauthorized, invalid confirmation and already-erasing outcomes are distinguished without automatic mutation replay

### Requirement: Scoped presentation and preserved legal drafts

Settings styling SHALL remain scoped and preserve the existing palette/fonts, semantic links/buttons, visible focus,44-by-44 CSS px controlled primary targets and responsive modal scrolling. Legal links SHALL use actual documents in a new tab with noopener noreferrer and preserve draft/mode/dialog; the shared footer SHALL occur once.

#### Scenario: Responsive modal and legal tab

- **GIVEN** seven base examples, a long email and a populated synthetic registration draft
- **WHEN** Chromium 320/375/1280 or WebKit 375 renders settings and a legal document opens in a new tab
- **THEN** there is no horizontal overflow, controls are reachable, target dimensions meet 44-by-44 CSS px and keyboard focus is visible
- **AND** the same draft/mode/dialog remains on return and unrelated diary/pro/cabinet controls are not restyled

### Requirement: Existing trust boundaries and future verification seam

The refactor SHALL preserve server-resolved session/roles, input validation, auth rate limits, DELETE scope/auth checks, CSP, consent and quota/trial/attribution. It SHALL render external strings as text and keep secrets out of artifacts. It SHALL reserve a component seam for future mandatory new-registration email verification without introducing invented verification state, requests or duplicate forms in this change.

#### Scenario: Rejected attacks remain rejected

- **GIVEN** guest/expired or forged account attempts, injection-like text, or auth 429 response
- **WHEN** settings renders or calls existing protected endpoints
- **THEN** API session authority remains unchanged, injection text is not executed and failures/rate limits are visible without automatic retry
- **AND** no client-supplied foreign account identifier grants access or deletes foreign data

#### Scenario: Registration outcome can evolve separately

- **GIVEN** current register behavior and the documented future verification panel insertion point
- **WHEN** settings handles its present outcomes
- **THEN** only current explicit success produces its existing success notice and no verification API is called
- **AND** a later verification_required/pending/check-mail outcome can be added without hardcoded authenticated/account-created success or a second registration form
