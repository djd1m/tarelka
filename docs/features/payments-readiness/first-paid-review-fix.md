# First eligible payment attribution correction

Independent final review reproduced a blocked payment with a provider-verified amount different from the frozen purchase price. Access was correctly refused, but the application still called the immutable first-paid helper. A `none` decision at that point could prevent a partner activated before the subsequent correctly funded purchase from receiving attribution.

The application now establishes this decision only for an active account, a non-scrubbed purchase, a non-blocked payment and an exact frozen amount. A correct amount with an unknown fee still establishes the decision while commission remains withheld. A correctly funded refund-before-success still preserves its first-paid decision for later owner review. Existing historical decisions are never rewritten.

Root added `tests/integration/payments-readiness-writers.test.ts`, literal title `a blocked amount mismatch cannot freeze attribution before the first correctly funded purchase`. It failed on the original code (one immutable decision instead of zero), then passed after the change. The test continues through later partner activation, a correctly funded purchase, the exact new first-payment reference and commission, and replay of the held payment without changing the decision.

The affected writer, actual cross-account notification/identity lock-order and known-ID maintenance suites passed together:31 real PostgreSQL checks. Full final combined-source review remains required; no real provider or production action was used for this correction. The independent reviewer also owns a stronger native HTTP/merchant fixture regression and will verify the corrected source separately.
