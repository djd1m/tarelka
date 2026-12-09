## ADDED Requirements

### Requirement: Owned food-photo day markers
The system SHALL return and mark only the caller's successful food-photo recognition days in the visible Moscow month, distinguishing those dates from selected/today and preserving diary date choice.

#### Scenario: Owned month
- **WHEN** an active caller requests a valid month
- **THEN** only distinct owned done/photo_id creation dates are returned without storage URLs or photo requests.

#### Scenario: Accessible date choice
- **WHEN** the caller opens the calendar and selects a date with keyboard or touch
- **THEN** marker labels, focus return and existing diary navigation work within the allowed range.

#### Scenario: Unavailable month data
- **WHEN** the month request fails or becomes stale
- **THEN** the UI reports the error or ignores the stale reply without pretending the month is empty or preventing date choice.
