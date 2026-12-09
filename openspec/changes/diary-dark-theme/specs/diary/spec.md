## ADDED Requirements

### Requirement: Approved diary visual hierarchy

The diary SHALL use the approved dark mockup palette and distinguish actionable controls
from read-only calorie, macro and streak information while displaying actual API values.

#### Scenario: Real saved values on mobile and desktop

- **GIVEN** API provides saved meals, actual day totals and streak
- **WHEN** the diary is rendered at 320, 375 and 1280 CSS px
- **THEN** real values are shown without invented goals, times or zero masses
- **AND** controls have visible focus, accessible names and touch targets of at least 44 by 44 CSS px
- **AND** the layout has no horizontal overflow in Chromium and WebKit

### Requirement: Protected nullable meal photo metadata

GET diary SHALL add a nullable same-origin protected photo path to each owned entry using
metadata in the existing read-only day transaction, without per-entry storage calls.

#### Scenario: Owned present and absent photos

- **GIVEN** an owning session has saved meals with present and absent normalized photos
- **WHEN** the session requests its diary day
- **THEN** both entries retain their saved numbers and receive a protected relative path or null
- **AND** the response contains no internal object key or signed storage URL

#### Scenario: Foreign inactive or deleted resources

- **GIVEN** another owner, an inactive stored photo owner or a deleted diary entry exists
- **WHEN** the caller requests a day or attempts to fetch a foreign photo
- **THEN** foreign or deleted entries are not returned as the caller's entries
- **AND** foreign or inactive-owner image access returns the existing not-found response before storage access

### Requirement: Resilient photo cards and result navigation

Each meal SHALL be one semantic link to its existing recognition result and SHALL keep
saved numbers and navigation usable when its image is absent, purged or unavailable.

#### Scenario: Photo fails after the day was read

- **GIVEN** a diary photo path was returned and its subsequent image request fails
- **WHEN** the diary displays that entry
- **THEN** it shows a neutral placeholder without a broken-image icon or retry loop
- **AND** the single keyboard-accessible meal link still opens the correct result

### Requirement: Existing date and diary state behavior

The diary SHALL preserve Europe/Moscow date semantics, latest-request ownership, consent
hints, actual streak and explicit loading, error, invalid-date and empty-day states.

#### Scenario: Delayed old date response

- **GIVEN** request A is pending and the user selects day B
- **WHEN** B completes before A
- **THEN** the selected date and rendered meals remain B after A completes
- **AND** future or invalid dates retain the existing validation behavior

#### Scenario: Empty day or consent declined

- **GIVEN** the day is empty or the local consent hint is declined
- **WHEN** the diary is opened
- **THEN** it shows the appropriate explanation and available action
- **AND** it does not create meals automatically or substitute demonstration data
