# Administrator interface update — 2026-12-06

The administrator navigation now groups workspace, courses/learning, orders/payments, and records. The discontinued legacy finance tab is removed; historical data is retained.

Learning progress shows one selected learner with searchable, paginated course rows. Security and administrative event tables use the same search and pagination controls, defaulting to ten rows. Tables retain their records and scroll within a bounded area. Order queries and fulfillment compensation use the shared button styles.

The payment verification screen reads the authenticated payment configuration. It distinguishes live, isolated test, closed/paused, and failed-to-read states. It no longer inserts the obsolete static payment-closed banner. No server settings, prices, permissions, payment processing or account sessions are changed.

The public pricing snapshot was refreshed from the existing official catalog: personal wealth has three published lectures, including lesson 1003. Prices are unchanged.

## Baseline and rollback

- Source baseline: fa7b87819e14884a7e94c8e20b43b8832c42fe2b.
- Published baseline: df513f5e4989bf89631e54e78cbcb810ebfdb0c1.
- Restore the baseline published tree in a new gh-pages commit to roll back. Database changes are not required.
- Private curriculum audit: 44 courses, 860 units, 1,136 tables, 1,443 rendered formulas, 192 tools; zero issues. The export stays outside this repository.
- Retain course revisions, stable content IDs and all existing learning records.
