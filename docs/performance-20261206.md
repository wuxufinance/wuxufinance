# Learning UI performance release

Baseline source: 3d013fd5b7e713d1fe1c4387111267f70ea4b3d1. Baseline Pages: 9dc60f46b9b5700ec1354e46ddd87e83fd0dee19.

1. Account/payment screens and public experiment families load through dynamic imports. Public experiment metadata is generated from the existing registry; model outputs are parity-tested.
2. Long lessons initially render three opening sections plus the target and its neighbors. Intersection observers hydrate nearby sections. Explicit section loading, expand-all and before-print preserve complete reading access.
3. A bounded six-pane memory restores input values and scroll positions, keyed by course, revision and pane. Password/file inputs are excluded. Hydrated reading sections are remembered.
4. Idle warmup preloads the account module and one same-origin next-lesson public introduction. Hidden pages, data-saving connections and 2G skip warmup. Protected bodies are not prefetched.
5. Memory-only diagnostic aggregates retain at most 200 timing samples; no identity, URLs, form contents or search text. Account settings expose counts, failures and duration percentiles.
6. Search uses a 180ms debounce and a reusable course-version index.
7. Route changes abort obsolete course fetches; generation checks prevent late responses from replacing the active screen.
8. Hidden documents skip heartbeat polling and verify immediately on return. Checks cannot overlap.
9. Hashed, minified, shared ESM/CSS assets are generated with esbuild. Canonical source URL bases are retained for navigation. Original vendor licenses remain distributed. Existing share-card PNG is 35,109 bytes; recompression did not reduce it, so it remains unchanged. GitHub Pages controls HTTP compression/cache headers.
10. Tool failures have local retries preserving inputs; account panels and course loads expose scoped retry controls.
11. Mobile layouts include 44px controls, 100dvh navigation, accessible horizontally scrollable tables, keyboard spacing, wrapping formulas and reduced-motion support.

## Validation

- npm ci; full npm test including synthetic performance, cancellation, session, permissions and existing financial-model suites.
- Full private curriculum audit: 44 courses, 860 units, 1,136 tables, 1,443 formulas, 192 registered tools; zero issues. No curriculum/database mutation in this release.
- Public boundary and SEO checks: zero issues. All generated assets are explicitly allowlisted through content/asset-manifest.json.
- Comparable minified learning-entry static dependency graph: 645,462 bytes before, 543,184 bytes after (15.85% reduction). This measures uncompressed JavaScript, not user-perceived latency. On-demand modules increase total optional output; actual timings are available in account diagnostics.

## Rollback

Restore the baseline source and Pages trees above with new commits. No database rollback or session reset is required. Rebuild using npm run build (full public build plus assets), or npm run build:assets after client-only changes. Do not hand-edit generated assets or lab metadata.
