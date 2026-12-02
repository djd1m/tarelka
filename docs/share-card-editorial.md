# Share card composition and calorie density — 2026-12-02

User-approved reference informs composition: enlarged original-photo window, compact
calories with three vertical macro chips, separate ingredient tiles (1–3 columns;
4/5 items use two rows), readable dish/source footer. Brand badge remains at64/64.
The original food and snapshot nutrition remain intact. No image/model generation.

A small vector star alone marks highest energy density, not largest portion calories.
Per user correction, no numerical density or explanatory legend is displayed.
Density comes from the immutable
per100g source snapshot, including complete weighted component snapshots. Unknown,
zero-mass, unmatched or nonfinite source data suppresses a global maximum claim.
Compare the full original list before card truncation; equal maxima can share the mark.

For the sample: cheese204kcal/50g with source408/100g →4.08kcal/g;
fat203kcal/25g with source812/100g →8.12kcal/g (star);
crispbread73roundedkcal/20g with source366/100g →3.66kcal/g.
Card total480; protein14g, fat39.5g, carbohydrate17.6g.

Only optional nested item metadata is added; no additional top-level payload fields.
USDA matching, diary data, totals, card UUID/link and consent policy are unchanged.
Tests cover density boundaries, partial/complete component data, hidden maxima,
geometry1..5, vector escaping/markers, photo attention crop, native font presence,
actual raster text bounds and badge contrast. Visual fixtures use the original photo.

Existing sample refresh stages a separate private S3 object, verifies bytes, checks
consent and unchanged row, then atomically swaps only the card object pointer.
Old object is removed only after reference checks. Maintenance journals stay private.

Validation: full unit805/805 (85 files, zero skipped), full TypeScript and ESLint PASS.
Independent agent reran92 relevant card tests and confirmed the207px shipped-font badge
word raster; the badge width allowance208px preserves the original radius padding.
Existing font-missing mutation, contrast3:1 and raster-bound thresholds remain intact;
footer probes moved to the new title position. Native375px previews for1/3/5 items checked.

Star-only refinement: numeric density and the footer legend removed at the owner's
request. A single small star sits in the marked ingredient tile's top-right corner.
Affected renderer checks41/41, TypeScript and scoped ESLint PASS.
