# Calendar algorithms

## Data Structures
MonthResult: {month: YYYY-MM, days: YYYY-MM-DD[]}; marker states loading|ok|error, never fake empty. No new health entities.

## Core Algorithms

### Algorithm: Owned month

REQUIREMENT: `FR-calendar-photo-markers-1`
REQUIREMENT: `AC-calendar-photo-markers-1`
REQUIREMENT: `NFR-calendar-photo-markers-1`
REALISES: SC-CAL-1
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Resolve session/account active; validate real month boundaries and present time; reject unsafe parameters; SELECT only current owner and return no-store.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

### Algorithm: Date meaning

REQUIREMENT: `FR-calendar-photo-markers-2`
REQUIREMENT: `AC-calendar-photo-markers-2`
REALISES: SC-CAL-2
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Build Moscow UTC month boundaries, select DISTINCT Moscow day of created_at for done/photo_id rows within bounds, retain purged metadata, sort dates.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

### Algorithm: Identity lifecycle

REQUIREMENT: `FR-calendar-photo-markers-3`
REQUIREMENT: `AC-calendar-photo-markers-3`
REALISES: SC-CAL-3
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Use account-only ownership when linked; otherwise NULL-account+device ownership; existing link transfers rows, clear UI on owner/open lifecycle, reject inactive account.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

### Algorithm: Calendar interaction

REQUIREMENT: `FR-calendar-photo-markers-4`
REQUIREMENT: `AC-calendar-photo-markers-4`
REALISES: SC-CAL-4
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Open native dialog, focus selected valid day; render Monday grid with text/shape legend; keyboard roving movement clamps valid range, select updates parent then closes/restores focus.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

### Algorithm: Request ownership

REQUIREMENT: `FR-calendar-photo-markers-5`
REQUIREMENT: `AC-calendar-photo-markers-5`
REQUIREMENT: `NFR-calendar-photo-markers-2`
REALISES: SC-CAL-5
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Capture generation, abort prior month, set loading; fetch one month without photo requests; accept only matching generation; retain explicit error/retry and always allow date choice.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

### Algorithm: Release regressions

REQUIREMENT: `FR-calendar-photo-markers-6`
REQUIREMENT: `AC-calendar-photo-markers-6`
REALISES: SC-CAL-6
INPUT: validated current session/month or UI event.
OUTPUT: owned dates or explicit UI/error outcome.
STEPS:
1. Read the corresponding specification requirement and apply its stated predicates before returning data.
2. Run isolated owner/date/concurrency/browser tests; preserve diary loader; bind reviewer to exact hashes and deploy with backups, additive schema and health/smoke checks.
3. Return only stated data, with no external storage side effect.
COMPLEXITY: O(m) matched month rows on server; calendar UI O(42) cells.

## Scenario Coverage

Scenarios in 01_specification.md: 6 · claimed by an algorithm: 6.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none
