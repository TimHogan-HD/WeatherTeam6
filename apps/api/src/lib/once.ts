/**
 * `build`'s value, made on the first call and kept.
 *
 * For the generated tables (climbing areas, the guidebook, the gauge stations):
 * about 2 MB of literals that most requests never read. As a module-level
 * constant each was built on every cold start (audit PERF-02). The bundle also
 * packs them as JSON (`scripts/bundle.mjs`), and `check:cold-start` fails when
 * a cold start builds one again.
 */
export function once<T extends object>(build: () => T): () => T {
  let value: T | undefined
  return () => (value ??= build())
}
