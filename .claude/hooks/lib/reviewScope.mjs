/**
 * How much of a PR the CI reviewer reads on this run.
 *
 * The required `review` check wants a summary naming every head commit, so
 * before 2026-10-07 each push re-reviewed the whole PR from scratch. Now the
 * first review is full, and a later push is reviewed from the last commit the
 * reviewer already covered: the full diff once, then only what changed.
 *
 * A full review is the fallback whenever the earlier one cannot be trusted to
 * cover the base of the new diff: no earlier summary, a force-push that dropped
 * the reviewed commit, or a PR marked ready or reopened (a deliberate re-look).
 */

import { REVIEW_HEADING } from './reviewGate.mjs'

/**
 * `maxTurns` is read twice, in two units. The CLI stops a run at that many
 * rounds; the action then fails a finished run whose reported turns exceed it,
 * and that count goes up with every tool call, several to a round. No run
 * measured passed 15 rounds, so the second reading is the one that bites: it
 * turns a finished, already paid for review red, and the re-run is paid again.
 *
 * Measured 2026-12-22 on the 49 reviews since the reviewers moved to the 5.6
 * models, which make more calls per round: full reviews reported up to 70 turns
 * and incremental ones up to 29, against limits of 40 and 20. Five went over:
 * two had found nothing blocking and failed only for this, and on the other
 * three the turn error hid the findings. The most a light review reported was
 * 11. Raising a limit does not make a review longer; before raising one again,
 * read the reported turns in the failed run's log.
 */
export const FULL = { mode: 'full', model: 'claude-opus-5-6', maxTurns: 80 }
export const INCREMENTAL = { mode: 'incremental', model: 'claude-sonnet-5-6', maxTurns: 40 }
/**
 * A full review that does not need Opus (2026-11-10): a Dependabot bump, or a
 * diff that changes no code or rules — only other Markdown and images. Of 40 runs measured
 * that week, Dependabot full reviews averaged $0.30 on Opus for a lockfile and
 * a version string. Any code file in the diff, or a diff that cannot be read,
 * keeps the Opus review.
 */
export const LIGHT = { mode: 'full', model: 'claude-sonnet-5-6', maxTurns: 20 }

/**
 * Markdown that sessions and the reviewer itself act on is not prose: a changed
 * rule changes what every later review accepts, so it keeps the Opus review.
 */
const RULES = /(^|\/)(CLAUDE|AGENTS)\.md$|(^|\/)\.claude\//i
const NO_CODE = /\.(md|png|jpe?g|gif|webp|svg)$/i

/** True when the PR needs no Opus pass: a Dependabot PR, or no code in the diff. */
export function isLightReview({ author, changedFiles }) {
  if (/^dependabot\[bot\]$/i.test(String(author ?? ''))) return true
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return false
  return changedFiles.every((f) => NO_CODE.test(String(f)) && !RULES.test(String(f)))
}

/**
 * A `git diff` with only what a merge from main moves taken out: whole hunk
 * headers and the `index` line's blob ids. Every other byte stays, whitespace
 * included, so a re-indent or an edit inside a string is still a change. Not
 * `git patch-id`, which ignores whitespace (the review of #564).
 */
export function normalizeDiff(diff) {
  return String(diff ?? '')
    .split('\n')
    .filter((line) => !line.startsWith('index '))
    .map((line) => (line.startsWith('@@ ') ? '@@' : line))
    .join('\n')
}

/** The commit the newest reviewer-bot summary names, or null. */
export function lastReviewedSha(comments) {
  if (!Array.isArray(comments)) return null
  for (const c of [...comments].reverse()) {
    const login = String(c?.user?.login ?? c?.author?.login ?? '')
    const body = String(c?.body ?? '')
    if (!/^claude(\[bot\])?$/i.test(login) || !body.includes(REVIEW_HEADING)) continue
    const m = /Commit:\s*([0-9a-f]{40})\b/.exec(body)
    if (m) return m[1]
  }
  return null
}

/**
 * `{ mode, model, maxTurns, since }`, plus `unchanged: true` on an incremental
 * scope whose push changed nothing in the PR's own diff. `isAncestor(sha)` says
 * whether `sha` is still in the head's history; `since` is null for a full
 * review.
 *
 * `prUnchanged(since)` (2026-11-10) says whether the PR's own changes against
 * its base are the same at the head as at `since`: a merge from main that
 * touched none of the PR's hunks. The incremental diff of such a push is
 * main's already-reviewed code, so the workflow can confirm the earlier review
 * instead of paying for a Sonnet pass over it. Anything but `true` (false,
 * unknown, a throw) reviews as before.
 */
export function pickScope({
  action,
  headSha,
  comments,
  isAncestor,
  author = null,
  changedFiles = null,
  prUnchanged = () => false,
}) {
  const since = lastReviewedSha(comments)
  if (action !== 'synchronize' || !since || since === headSha || !isAncestor(since)) {
    return { ...(isLightReview({ author, changedFiles }) ? LIGHT : FULL), since: null }
  }
  let unchanged = false
  try {
    unchanged = prUnchanged(since) === true
  } catch {
    // Unknown is reviewed.
  }
  return unchanged ? { ...INCREMENTAL, since, unchanged: true } : { ...INCREMENTAL, since }
}
