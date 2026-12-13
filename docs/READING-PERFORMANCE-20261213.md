# Progressive course reading

Long public lessons previously rendered every unit and case synchronously, including all formula and SVG expansion. Render only the first readable unit initially, retain section headings, and hydrate nearby units one per animation frame. Explicit read buttons cover browsers without IntersectionObserver. Public preview filtering stays server-derived. Learner concept routes render only the requested unit initially, queue nearby units and explicit full expansion, and avoid offscreen layout/paint. Detached route work is discarded.

Validation: npm ci and full npm test; added 80-unit regression checks for bounded initial rendering, paid preview filtering, case deferral, explicit fallback, queue deduplication and detached-node cancellation. All 51 private course payloads pass the unchanged renderer audit. Browser QA verifies chapter jumps, formulas/tables, deferred calculators and 375px inner viewport without horizontal page overflow.

Cold Node renderer comparisons (not end-to-end user timing): wealth lesson 5 initially rendered 8327 nodes/80 formulas in 232ms, now 319 nodes/0 offscreen formulas in 5ms; fund lesson 1 changed from 7280 nodes/83 formulas in 187ms to 524 nodes/0 offscreen formulas in 4ms. Deferred material is loaded as it approaches the viewport; content remains intact.

No curriculum, learning records, database access rules or payment behavior is changed. Prior source 1d18bf0b3b4feac17cb712e170df4e5020836c56 and pages 7d99ed4caab0e7a944f2bca9385a3390d76d40de are rollback points. Only course-reader and learner entry pages use new bundles; other entry pages and their deployed dependencies are retained.
