#!/usr/bin/env node
/**
 * Acceptance check for the Claude Code hooks. Run with `npm run check:hooks`.
 *
 * This exists because the previous hooks were broken for their entire life and
 * nothing noticed: they parsed stdin with `python3`, which on this machine is
 * the Windows Store stub, so every guard silently passed. A hook that is not
 * exercised is indistinguishable from one that is absent — the same reasoning
 * that put `check:add-location` under apps/api/src/scripts.
 *
 * Each case feeds a real hook payload to the real hook over stdin and asserts
 * the exit code and, where it matters, the output. No mocks.
 */

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { classifyPr, latestPerName, onlyRequired, ownPrVerdict, prsToFinish } from './lib/prWait.mjs'
import { reviewCoversHead } from './lib/reviewGate.mjs'
import { landedPr, remoteBranchName } from './lib/gitState.mjs'
import { FULL, INCREMENTAL, LIGHT, lastReviewedSha, normalizeDiff, pickScope } from './lib/reviewScope.mjs'

const here = dirname(fileURLToPath(import.meta.url))

// Under Claude Code (CLAUDECODE=1) only failures and the totals print: the PASS
// lines were 10 KB of every run a session read (2026-11-10). People and CI
// still see every line.
const logPass = (line) => {
  if (!process.env.CLAUDECODE) console.log(line)
}
const PRE = join(here, 'pre-tool-safety.mjs')
const POST = join(here, 'post-push-review.mjs')
const STOP = join(here, 'session-finish-check.mjs')
const SESSION_START = join(here, 'session-start-state.mjs')

const BLOCK = 2
const ALLOW = 0

// The hooks key a session on the Claude process when CLAUDE_PID is set, and a
// run under Claude Code inherits it. Scenarios set it themselves.
delete process.env.CLAUDE_PID

/** Run a hook with a payload on stdin and return { code, stdout, stderr }. */
function run(hookPath, payload) {
  const result = spawnSync(process.execPath, [hookPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  })
  return {
    code: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } })
const write = (file_path) => ({ tool_name: 'Write', tool_input: { file_path } })
const edit = (file_path) => ({ tool_name: 'Edit', tool_input: { file_path } })
const ps = (command) => ({ tool_name: 'PowerShell', tool_input: { command } })

/** [description, hook, payload, expectedExit, expectedOutputFragment?] */
const cases = [
  // ---- must block -------------------------------------------------------
  ['drizzle-kit push', PRE, bash('npx drizzle-kit push'), BLOCK, 'db:generate'],
  ['drizzle-kit push --force', PRE, bash('cd apps/api && npx drizzle-kit push --force'), BLOCK],
  ['npm run db:push', PRE, bash('npm run db:push'), BLOCK],
  ['rm -rf', PRE, bash('rm -rf ./dist'), BLOCK, 'Recursive force delete'],
  ['rm -fr (reversed flags)', PRE, bash('rm -fr ./dist'), BLOCK],
  ['rm -r -f (split flags)', PRE, bash('rm -r -f ./dist'), BLOCK],
  ['rm --recursive --force', PRE, bash('rm --recursive --force ./dist'), BLOCK],
  ['DROP TABLE', PRE, bash('psql -c "DROP TABLE users"'), BLOCK, 'DROP'],
  ['DROP DATABASE', PRE, bash('psql -c "drop database weatherteam6"'), BLOCK],
  ['TRUNCATE CASCADE', PRE, bash('psql -c "TRUNCATE locations CASCADE"'), BLOCK],
  ['redirect into .env', PRE, bash('echo "SECRET=1" > .env'), BLOCK, '.env.example'],
  ['append into .env', PRE, bash('echo "SECRET=1" >> .env'), BLOCK],
  ['tee into .env', PRE, bash('echo x | tee .env'), BLOCK],
  ['tee -a into .env', PRE, bash('echo x | tee -a .env'), BLOCK],
  ['redirect into a .env in another directory', PRE, bash('echo x > apps/api/.env'), BLOCK],
  ['redirect into a quoted .env path', PRE, bash('echo x > "$PWD/.env"'), BLOCK],
  ['redirect into a partly quoted .env path', PRE, bash('echo x > "$PWD"/apps/api/.env'), BLOCK],
  ['redirect into .env.local', PRE, bash('echo x > .env.local'), BLOCK],
  ['copy the example to .env', PRE, bash('cp .env.example .env'), BLOCK],
  ['copy to .env before another command', PRE, bash('cp .env.example apps/api/.env && npm run dev'), BLOCK],
  ['copy to .env, errors hidden', PRE, bash('cp .env.example .env 2>/dev/null || true'), BLOCK],
  ['copy to .env, output merged', PRE, bash('cp .env.example .env 2>&1'), BLOCK],
  ['copy to .env, then a comment', PRE, bash('cp .env.example apps/api/.env # local'), BLOCK],
  ['copy to .env, then a comment with an apostrophe', PRE, bash("cp .env.example .env # the owner's copy"), BLOCK],
  ['copy to .env after a first-line comment', PRE, bash("# the owner's example\ncp .env.example .env && echo 'done'"), BLOCK],
  ['copy to .env from a quoted path with &', PRE, bash('cp "R&D/env.sample" apps/api/.env'), BLOCK],
  ['copy to .env in the background', PRE, bash('cp .env.example .env & npm run dev'), BLOCK],
  ['touch .env', PRE, bash('touch apps/api/.env'), BLOCK],
  ['Write to .env.local', PRE, write('/repo/apps/miniapp/.env.local'), BLOCK],
  ['drizzle-kit@latest push', PRE, bash('npx drizzle-kit@latest push'), BLOCK],
  ['drizzle-kit push behind a flag', PRE, bash('npx drizzle-kit --config drizzle.config.ts push'), BLOCK],
  ['Write to .env', PRE, write('c:/Users/Tim/code/weatherteam6/.env'), BLOCK, '.env.example'],
  ['Edit .env (posix path)', PRE, edit('/repo/.env'), BLOCK],
  ['Write a migration .sql', PRE, write('apps/api/drizzle/0003_add_col.sql'), BLOCK, 'db:generate'],
  ['Edit drizzle/meta', PRE, edit('apps/api/drizzle/meta/_journal.json'), BLOCK],
  ['PS Remove-Item -Recurse -Force', PRE, ps('Remove-Item -Recurse -Force .\\dist'), BLOCK, 'Recursive force delete'],
  ['PS rm -r -fo (alias, prefixes)', PRE, ps('rm -r -fo dist'), BLOCK],
  ['PS ri -Force -Recurse after cd', PRE, ps('cd apps; ri dist -Force -Recurse'), BLOCK],
  ['PS rd /s /q', PRE, ps('cmd /c rd /s /q dist'), BLOCK],
  ['PS DROP TABLE', PRE, ps('psql -c "DROP TABLE users"'), BLOCK, 'DROP'],
  ['PS Set-Content .env', PRE, ps('Set-Content .env "SECRET=1"'), BLOCK, '.env.example'],
  ['PS redirect into .env', PRE, ps('"SECRET=1" > .env'), BLOCK],
  ['PS Set-Content into another directory', PRE, ps('Set-Content -Path apps\\api\\.env -Value "SECRET=1"'), BLOCK],
  ['PS Set-Content .env.local', PRE, ps('Set-Content .env.local "SECRET=1"'), BLOCK],
  ['PS Copy-Item to .env', PRE, ps('Copy-Item .env.example .env'), BLOCK],
  ['PS Copy-Item -Destination .env', PRE, ps('Copy-Item -Path .env.example -Destination apps/api/.env -Force'), BLOCK],
  ['PS Copy-Item to .env, errors hidden', PRE, ps('Copy-Item .env.example .env 2>$null'), BLOCK],
  ['PS drizzle-kit@latest push', PRE, ps('npx drizzle-kit@latest push'), BLOCK],
  ['PS drizzle-kit push', PRE, ps('npx drizzle-kit push'), BLOCK],

  // ---- must allow (regression guards against over-blocking) -------------
  ['db:generate is fine', PRE, bash('npm run db:generate'), ALLOW],
  ['generate then push is fine', PRE, bash('npm run db:generate && git push'), ALLOW],
  ['git push alone', PRE, bash('git push origin main'), ALLOW],
  ['plain rm', PRE, bash('rm ./tmp.txt'), ALLOW],
  ['rm -r without -f', PRE, bash('rm -r ./dist'), ALLOW],
  ['rm -f without -r', PRE, bash('rm -f ./tmp.txt'), ALLOW],
  ['separate rm -r and rm -f', PRE, bash('rm -r a && rm -f b'), ALLOW],
  ['Write to .env.example', PRE, write('.env.example'), ALLOW],
  ['redirect into a nested .env.example', PRE, bash('echo "KEY=" >> apps/api/.env.example'), ALLOW],
  ['copying .env.example elsewhere, errors hidden', PRE, bash('cp .env.example /tmp/keys.txt 2>/dev/null &'), ALLOW],
  ['reading .env.example into another file', PRE, bash('cp .env.example /tmp/keys.txt'), ALLOW],
  ['a command that only names .env', PRE, bash('ls -la .env; git check-ignore .env'), ALLOW],
  ['a file whose name only contains .env', PRE, bash('echo x > src/env.ts && cat .envrc > /tmp/x'), ALLOW],
  ['drizzle-kit generate, then git push', PRE, bash('npx drizzle-kit@latest generate && git push'), ALLOW],
  ['redirect into .env.example', PRE, bash('echo "KEY=" > .env.example'), ALLOW],
  ['Write a normal file', PRE, write('apps/api/src/lib/http.ts'), ALLOW],
  ['Write schema.ts', PRE, write('apps/api/src/db/schema.ts'), ALLOW],
  ['npm run test', PRE, bash('npm run test'), ALLOW],
  ['empty stdin does not block', PRE, null, ALLOW],
  ['PS Remove-Item without -Force', PRE, ps('Remove-Item -Recurse .\\dist'), ALLOW],
  ['PS Remove-Item -Force on a file', PRE, ps('Remove-Item -Force tmp.txt'), ALLOW],
  ['PS Set-Content .env.example', PRE, ps('Set-Content .env.example "KEY="'), ALLOW],
  ['PS Get-ChildItem -Recurse -Force', PRE, ps('Get-ChildItem -Recurse -Force'), ALLOW],
  ['PS npm run test', PRE, ps('npm run test'), ALLOW],
  // A search pattern is data, not a command (refused live on 2026-10-07).
  ['grep for drizzle-kit push', PRE, bash("grep -n 'drizzle-kit push' .claude/hooks/check-hooks.mjs"), ALLOW],
  ['rg for DROP TABLE after a pipe', PRE, bash('git log -p | rg "DROP TABLE"'), ALLOW],
  ['git grep for TRUNCATE CASCADE', PRE, bash("git grep -n 'truncate locations cascade'"), ALLOW],
  ['PS Select-String for drizzle-kit push', PRE, ps("Select-String -Pattern 'drizzle-kit push' -Path *.md"), ALLOW],
  ['a real push after a grep is still caught', PRE, bash("grep -q x f && npx drizzle-kit push"), BLOCK],
  ['a command substituted into a grep is still caught', PRE, bash('grep "$(npx drizzle-kit push)" f'), BLOCK],
  ['a grep pattern with | inside its quotes is data', PRE, bash('ls; grep -n "prettier\\|drizzle-kit push\\|db:push" f | head'), ALLOW],
  ['a real push piped after a quoted grep is still caught', PRE, bash('grep -n "a\\|b" f | npx drizzle-kit push'), BLOCK],

  // NOTE: the "prose about a forbidden command" cases used to live here. They
  // carry `git commit` payloads, so once the default-branch guard landed their
  // verdict depended on the ambient checked-out branch — they passed on a
  // feature branch and failed on `main`. Moved to `gitScenarios`. The assertion
  // below stops the category from coming back.

  // A real command after a message is still caught. These block regardless of
  // branch, so ambient state cannot change the verdict.
  [
    'real rm -rf after a commit message',
    PRE,
    bash("git commit -m 'tidy' && rm -rf ./dist"),
    BLOCK,
  ],
  [
    'real drizzle push after a commit message',
    PRE,
    bash("git commit -m 'schema' && npx drizzle-kit push"),
    BLOCK,
  ],
  [
    'heredoc redirect into .env is still caught',
    PRE,
    bash("cat > .env <<'EOF'\nSECRET=1\nEOF"),
    BLOCK,
  ],

  // Note: the `git commit` advisory cases are NOT here. The default-branch
  // guard reads real git state, so their verdict depends on which branch the
  // repo happens to be on — they live in `gitScenarios` with a controlled repo.

  // ---- post-push --------------------------------------------------------
  ['gh pr create points at the blocking review check', POST, bash('gh pr create --fill'), ALLOW, 'blocking findings'],
  ['git push alone is silent (CI re-reviews pushes)', POST, bash('git push -u origin HEAD'), ALLOW],
  ['unrelated command is silent', POST, bash('npm run test'), ALLOW],
]

let failures = 0
let passes = 0

/* ------------------------------------------------------------------ *
 * Categorical guard against the ambient-state bug.
 *
 * Cases in `cases` run with the *real* repo as cwd, so any payload whose
 * verdict depends on git state gives a different answer depending on which
 * branch happens to be checked out. That shipped twice: `git commit` cases
 * expecting ALLOW passed on a feature branch and failed on `main` once the
 * default-branch guard landed. Fixing the instances was not enough — this
 * asserts the category.
 *
 * A `git commit` case expecting ALLOW belongs in `gitScenarios`, which controls
 * the branch. One expecting BLOCK is fine here only if it blocks for a reason
 * unrelated to the branch.
 * ------------------------------------------------------------------ */
for (const [name, , payload, expectedCode] of cases) {
  const command = payload?.tool_input?.command ?? ''
  if (/\bgit\s+commit\b/.test(command) && expectedCode === ALLOW) {
    failures += 1
    console.log(`  FAIL  [meta] "${name}" carries a git-commit payload expecting ALLOW`)
    console.log('          Its verdict depends on the ambient branch. Move it to gitScenarios.')
  }
}

for (const [name, hook, payload, expectedCode, fragment] of cases) {
  const result =
    payload === null
      ? (() => {
          const r = spawnSync(process.execPath, [hook], { input: '', encoding: 'utf8' })
          return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
        })()
      : run(hook, payload)

  const output = result.stdout + result.stderr
  const codeOk = result.code === expectedCode
  const fragmentOk = fragment ? output.includes(fragment) : true

  // A case with no expected fragment and an ALLOW verdict on the post hook
  // should produce no additionalContext at all.
  const silenceOk =
    hook === POST && !fragment && expectedCode === ALLOW ? output.trim() === '' : true

  // Text the post hook means Claude to read must be where Claude Code reads it:
  // `hookSpecificOutput.additionalContext`. A bare substring check passed for a
  // month while the field sat at the top level, unread.
  let shapeOk = true
  if (hook === POST && fragment) {
    try {
      shapeOk = String(JSON.parse(result.stdout).hookSpecificOutput?.additionalContext ?? '').includes(fragment)
    } catch {
      shapeOk = false
    }
  }

  if (codeOk && fragmentOk && silenceOk && shapeOk) {
    passes += 1
    logPass(`  PASS  ${name}`)
  } else {
    failures += 1
    console.log(`  FAIL  ${name}`)
    if (!codeOk) console.log(`          expected exit ${expectedCode}, got ${result.code}`)
    if (!fragmentOk) console.log(`          expected output to contain: ${fragment}`)
    if (!silenceOk) console.log(`          expected no output, got: ${output.trim()}`)
    if (!shapeOk) console.log('          expected the text in hookSpecificOutput.additionalContext')
  }
}

/* ------------------------------------------------------------------ *
 * The review-state, review-scope and PR-wait logic, pure. The gh-backed parts
 * stand down offline; the live path needs GitHub and is exercised by landing a
 * real PR.
 * ------------------------------------------------------------------ */
const SHA = 'a'.repeat(40)
const bot = (body, login = 'claude[bot]') => ({ user: { login }, body })
const gateCases = [
  ['review: heading and head SHA covers', reviewCoversHead([bot(`## Claude review\nCommit: ${SHA}`)], SHA), true],
  ['review: an earlier commit does not cover', reviewCoversHead([bot(`## Claude review\nCommit: ${'b'.repeat(40)}`)], SHA), false],
  ['review: SHA without the heading does not cover', reviewCoversHead([bot(`Commit: ${SHA}`)], SHA), false],
  ['review: a human cannot post the review', reviewCoversHead([bot(`## Claude review\nCommit: ${SHA}`, 'TimHogan-HD')], SHA), false],
  ['review: the old plugin summary does not cover', reviewCoversHead([bot('## Code review\n\nNo issues found.')], SHA), false],
  ['review: no head SHA covers nothing', reviewCoversHead([bot('## Claude review')], ''), false],
  // A squash-merged branch is not unshipped work (lib/gitState.mjs landedPr).
  ['landed: a merged PR at the head is found', landedPr([{ number: 7, merged_at: '2026-11-11T00:00:00Z', head: { sha: SHA } }], SHA), 7],
  ['landed: a commit after the merge is new work', landedPr([{ number: 7, merged_at: '2026-11-11T00:00:00Z', head: { sha: 'b'.repeat(40) } }], SHA), null],
  ['landed: a closed, unmerged PR does not count', landedPr([{ number: 7, merged_at: null, head: { sha: SHA } }], SHA), null],
  ['landed: unreadable is not landed', landedPr(null, SHA), null],
  // The CI reviewer's scope (lib/reviewScope.mjs).
  ...(() => {
    const OLD = 'b'.repeat(40)
    const reviewed = [bot(`## Claude review\nCommit: ${OLD}`)]
    const scope = (over) =>
      pickScope({ action: 'synchronize', headSha: SHA, comments: reviewed, isAncestor: () => true, ...over })
    return [
      ['scope: a push after a review is incremental from it', scope({}), { ...INCREMENTAL, since: OLD }],
      ['scope: no earlier summary is full', scope({ comments: [] }), { ...FULL, since: null }],
      ['scope: a human-posted summary does not count', scope({ comments: [bot(`## Claude review\nCommit: ${OLD}`, 'TimHogan-HD')] }), { ...FULL, since: null }],
      ['scope: a force-push past the reviewed commit is full', scope({ isAncestor: () => false }), { ...FULL, since: null }],
      ['scope: ready_for_review is full', scope({ action: 'ready_for_review' }), { ...FULL, since: null }],
      ['scope: a Dependabot PR is a light full review', scope({ comments: [], author: 'dependabot[bot]' }), { ...LIGHT, since: null }],
      ['scope: a docs-only PR is a light full review', scope({ comments: [], changedFiles: ['README.md', 'docs/images/a.png'] }), { ...LIGHT, since: null }],
      ['scope: a change to CLAUDE.md keeps Opus', scope({ comments: [], changedFiles: ['CLAUDE.md'] }), { ...FULL, since: null }],
      ['scope: a change to a rule file keeps Opus', scope({ comments: [], changedFiles: ['README.md', '.claude/rules/scoring.md'] }), { ...FULL, since: null }],
      ['scope: a change to a nested CLAUDE.md keeps Opus', scope({ comments: [], changedFiles: ['apps/api/CLAUDE.md'] }), { ...FULL, since: null }],
      ['scope: one code file keeps Opus', scope({ comments: [], changedFiles: ['README.md', 'apps/api/src/app.ts'] }), { ...FULL, since: null }],
      ['scope: an unreadable diff keeps Opus', scope({ comments: [], changedFiles: [] }), { ...FULL, since: null }],
      ['scope: unknown files keep Opus', scope({ comments: [], changedFiles: null }), { ...FULL, since: null }],
      ['scope: a Dependabot push after a review is still incremental', scope({ author: 'dependabot[bot]' }), { ...INCREMENTAL, since: OLD }],
      ['scope: a merge from main that left the PR diff alone is unchanged', scope({ prUnchanged: (s) => s === OLD }), { ...INCREMENTAL, since: OLD, unchanged: true }],
      ['scope: a merge that changed the PR diff is reviewed', scope({ prUnchanged: () => false }), { ...INCREMENTAL, since: OLD }],
      ['scope: an unreadable PR diff is reviewed', scope({ prUnchanged: () => { throw new Error('git') } }), { ...INCREMENTAL, since: OLD }],
      ['scope: only true counts as unchanged', scope({ prUnchanged: () => 'yes' }), { ...INCREMENTAL, since: OLD }],
      ['scope: ready_for_review is full even when unchanged', scope({ action: 'ready_for_review', prUnchanged: () => true }), { ...FULL, since: null }],
      ...(() => {
        const d = (at, idx, body) => `diff --git a/x b/x\nindex ${idx}..1111111 100644\n@@ -${at},3 +${at},3 @@ f()\n ${body}`
        return [
          ['scope: a moved hunk normalises the same', normalizeDiff(d(10, 'aaaaaaa', '-a\n+b')) === normalizeDiff(d(14, 'bbbbbbb', '-a\n+b')), true],
          ['scope: a whitespace change is still a change', normalizeDiff(d(10, 'aaaaaaa', '-a\n+  b')) === normalizeDiff(d(10, 'aaaaaaa', '-a\n+ b')), false],
        ]
      })(),
      ['scope: the newest summary is the base', lastReviewedSha([...reviewed, bot(`## Claude review\nCommit: ${'c'.repeat(40)}`)]), 'c'.repeat(40)],
    ]
  })(),
  // wait:pr's outcome for one poll (lib/prWait.mjs). Shapes as REST returns them.
  ...(() => {
    const ok = (name) => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })
    const running = (name) => ({ name, status: 'IN_PROGRESS', conclusion: '' })
    const snap = (over) => ({
      merged: false, open: true, headSha: SHA, startSha: SHA, mergeable: true, mergeableState: 'clean',
      checks: [ok('ci'), ok('review')], reviewed: true, exempt: false, findings: 0, elapsedMs: 60_000, ...over,
    })
    const outcome = (over) => classifyPr(snap(over))?.outcome ?? 'waiting'
    return [
      ['wait: green and reviewed is ready', outcome({}), 'ready'],
      ['wait: a running check keeps waiting', outcome({ checks: [ok('ci'), running('review')] }), 'waiting'],
      ['wait: a failed check is ci-failed', outcome({ checks: [ok('ci'), { name: 'review', status: 'COMPLETED', conclusion: 'FAILURE' }] }), 'ci-failed'],
      ['wait: a failed commit status is ci-failed', outcome({ checks: [ok('ci'), { name: 'check-ui', state: 'FAILURE' }] }), 'ci-failed'],
      ['wait: a pending commit status keeps waiting', outcome({ checks: [ok('ci'), { name: 'check-ui', state: 'PENDING' }] }), 'waiting'],
      // Conflicts start no workflows, so this must not read as "still waiting".
      ['wait: a conflict is reported, not waited on', outcome({ mergeable: false, mergeableState: 'dirty', checks: [] }), 'conflict'],
      ['wait: no checks yet, just pushed, keeps waiting', outcome({ checks: [], elapsedMs: 30_000 }), 'waiting'],
      ['wait: no checks after the grace period is no-checks', outcome({ checks: [], elapsedMs: 4 * 60_000 }), 'no-checks'],
      ['wait: green with no review summary is no-review', outcome({ reviewed: false }), 'no-review'],
      ['wait: an exempt PR needs no review', outcome({ reviewed: false, exempt: true }), 'ready'],
      ['wait: green but behind main is behind', outcome({ mergeableState: 'behind' }), 'behind'],
      ['wait: a new push mid-wait is head-changed', outcome({ startSha: 'b'.repeat(40) }), 'head-changed'],
      ['wait: mergeable still computing keeps waiting', outcome({ mergeable: null, mergeableState: 'unknown' }), 'waiting'],
      ['wait: merged is merged', outcome({ merged: true, open: false }), 'merged'],
      ['wait: inline findings are named in ready', /2 inline comment/.test(classifyPr(snap({ findings: 2 })).message), true],
      // 2026-11-04: a green draft reached no-review, whose rerun re-skipped.
      ['wait: a green draft is draft, not no-review', outcome({ draft: true, reviewed: false }), 'draft'],
      ['wait: a pending draft keeps waiting', outcome({ draft: true, checks: [ok('ci'), running('review')] }), 'waiting'],
      // A background wait must outlast arming, or a later red check wakes nobody.
      ['wait: armed and pending keeps waiting', outcome({ autoMerge: true, checks: [ok('ci'), running('review')] }), 'waiting'],
      ['wait: armed and green keeps waiting for the merge', outcome({ autoMerge: true }), 'waiting'],
      ['wait: armed then merged is merged', outcome({ autoMerge: true, merged: true, open: false }), 'merged'],
      ['wait: armed but failed is ci-failed', outcome({ autoMerge: true, checks: [ok('ci'), { name: 'review', status: 'COMPLETED', conclusion: 'FAILURE' }] }), 'ci-failed'],
      ['wait: a failed review explains blocking findings', /blocking findings/.test(classifyPr(snap({ checks: [ok('ci'), { name: 'review', status: 'COMPLETED', conclusion: 'FAILURE' }] })).message), true],
      ['wait: ready says arm when auto-merge is allowed', /--auto/.test(classifyPr(snap({ number: 5, autoMergeAllowed: true })).message), true],
      ['wait: ready says merge over REST when it is not', /pulls\/5\/merge/.test(classifyPr(snap({ number: 5, autoMergeAllowed: false })).message), true],
      // GraphQL is refused in cloud sessions, so no advice may need it.
      ['wait: no outcome names gh pr update-branch', [classifyPr(snap({ mergeableState: 'behind' })), classifyPr(snap({}))].some((v) => /gh pr update-branch|gh pr merge \S+ --squash --delete-branch\.?$/.test(v.message)), false],
    ]
  })(),
  // The Stop hook's verdict on the session's own PR. Shapes as `gh pr list` returns them.
  ...(() => {
    const ok = { __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' }
    const running = { __typename: 'CheckRun', name: 'review', status: 'IN_PROGRESS', conclusion: '' }
    const failed = { __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'FAILURE' }
    const pr = (over) => ({ number: 7, title: 't', headRefName: 'feat/x', mergeable: 'MERGEABLE', statusCheckRollup: [ok, running], ...over })
    const waiter = { id: 'b1', type: 'shell', status: 'running', command: 'npm run wait:pr', description: 'Wait for CI' }
    const blocks = (over, ctx = {}) => ownPrVerdict({ pr: pr(over), backgroundTasks: [], stopHookActive: false, ...ctx }) !== null
    return [
      // The 2026-10-21 failure: "I'll merge when it's green" with nothing running.
      ['stop: own PR pending with nothing running blocks', blocks({}), true],
      ['stop: the block names wait:pr', ownPrVerdict({ pr: pr({}), backgroundTasks: [], stopHookActive: false }).join('\n').includes('npm run wait:pr'), true],
      ['stop: pending blocks again on a continued turn', blocks({}, { stopHookActive: true }), true],
      ['stop: own PR pending with wait:pr in the background is allowed', blocks({}, { backgroundTasks: [waiter] }), false],
      ['stop: a finished wait:pr does not count', blocks({}, { backgroundTasks: [{ ...waiter, status: 'completed' }] }), true],
      ['stop: some other background task does not count', blocks({}, { backgroundTasks: [{ ...waiter, command: 'npm run check:ui' }] }), true],
      ['stop: checks not started yet blocks', blocks({ statusCheckRollup: [] }), true],
      ['stop: green is left to the merge checks', blocks({ statusCheckRollup: [ok] }), false],
      ['stop: a conflict blocks once', blocks({ mergeable: 'CONFLICTING', statusCheckRollup: [] }), true],
      ['stop: a conflict allows a continued turn', blocks({ mergeable: 'CONFLICTING', statusCheckRollup: [] }, { stopHookActive: true }), false],
      ['stop: a failed check blocks once', blocks({ statusCheckRollup: [failed] }), true],
      ['stop: a failed check allows a continued turn', blocks({ statusCheckRollup: [failed] }, { stopHookActive: true }), false],
      // An older Claude Code sends no background_tasks: nudge once, never loop.
      ['stop: no background_tasks field blocks once', blocks({}, { backgroundTasks: undefined }), true],
      ['stop: no background_tasks field allows a continued turn', blocks({}, { backgroundTasks: undefined, stopHookActive: true }), false],
      ['stop: no PR for the branch is not this check\'s', ownPrVerdict({ pr: undefined, backgroundTasks: [], stopHookActive: false }), null],
      // Auto-merge allowed (owner, 2026-11-04): arming it is the hand-off.
      // Reviewer, #496: armed and pending locally with no waiter left nothing to report a red check.
      ['auto: armed and pending locally with no waiter blocks once', blocks({ autoMerge: true }, { autoMergeAllowed: true }), true],
      ['auto: armed and pending locally with wait:pr running is allowed', blocks({ autoMerge: true }, { autoMergeAllowed: true, backgroundTasks: [waiter] }), false],
      ['auto: armed and pending in a cloud session is allowed', blocks({ autoMerge: true }, { autoMergeAllowed: true, cloud: true }), false],
      ['auto: armed and pending allows a continued turn', blocks({ autoMerge: true }, { autoMergeAllowed: true, stopHookActive: true }), false],
      ['auto: armed and pending with no background_tasks field blocks once', blocks({ autoMerge: true }, { autoMergeAllowed: true, backgroundTasks: undefined }), true],
      ['auto: armed and green is allowed', blocks({ autoMerge: true, statusCheckRollup: [ok] }, { autoMergeAllowed: true }), false],
      ['auto: armed but failed blocks once', blocks({ autoMerge: true, statusCheckRollup: [failed] }, { autoMergeAllowed: true }), true],
      ['auto: not armed blocks', blocks({}, { autoMergeAllowed: true }), true],
      ['auto: not armed names the arm command', ownPrVerdict({ pr: pr({}), backgroundTasks: [], stopHookActive: false, autoMergeAllowed: true }).join('\n').includes('enable_pr_auto_merge'), true],
      ['auto: not armed allows a continued turn', blocks({}, { autoMergeAllowed: true, stopHookActive: true }), false],
      ['auto: not armed and green still blocks', blocks({ statusCheckRollup: [ok] }, { autoMergeAllowed: true }), true],
      ['draft: the own draft blocks once', blocks({ isDraft: true }, { autoMergeAllowed: true }), true],
      ['draft: the own draft allows a continued turn', blocks({ isDraft: true }, { autoMergeAllowed: true, stopHookActive: true }), false],
      ['draft: the block says how to mark it ready', ownPrVerdict({ pr: pr({ isDraft: true }), backgroundTasks: [], stopHookActive: false }).join('\n').includes('update_pull_request'), true],
      // 2026-10-21: the optional 10-minute UI check held every PR's wait.
      ...(() => {
        const ui = { __typename: 'CheckRun', name: 'check-ui', status: 'IN_PROGRESS', conclusion: '' }
        const doneReview = { ...running, status: 'COMPLETED', conclusion: 'SUCCESS' }
        const cut = (rollup, required) => onlyRequired(rollup, required)
        return [
          ['required: a pending optional check does not hold a green PR', blocks({ statusCheckRollup: cut([ok, doneReview, ui], ['ci', 'review']) }), false],
          ['required: a pending required check still blocks', blocks({ statusCheckRollup: cut([ok, running, ui], ['ci', 'review']) }), true],
          ['required: a required status context is kept', cut([{ context: 'deploy', state: 'PENDING' }], ['deploy']).length, 1],
          ['required: unreadable protection keeps every check', cut([ok, ui], null).length, 2],
          ['required: no required checks keeps every check', cut([ok, ui], []).length, 2],
          // #496, 2026-11-04: marking ready cancelled a review run; the newer run is the check.
          ...(() => {
            const old = { name: 'review', status: 'COMPLETED', conclusion: 'CANCELLED', startedAt: '2026-11-04T03:16:05Z' }
            const now = { name: 'review', status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-11-04T03:16:08Z' }
            return [
              ['latest: a superseded cancelled run is dropped', JSON.stringify(latestPerName([old, now, ok])), JSON.stringify([now, ok])],
              ['latest: order does not matter', JSON.stringify(latestPerName([now, old])), JSON.stringify([now])],
              ['latest: a superseded cancel does not block as failed', blocks({ statusCheckRollup: latestPerName([ok, old, now]) }, { stopHookActive: true }), true],
              ['latest: without start times the first listed is kept', latestPerName([{ name: 'x', id: 2 }, { name: 'x', id: 1 }])[0].id, 2],
            ]
          })(),
        ]
      })(),
    ]
  })(),
  // Which open PRs the Stop hook's merge checks may hold a turn for. 2026-11-03:
  // another session's PR must not prompt this one, draft or not.
  ...(() => {
    const pr = (over) => ({ number: 9, title: 't', headRefName: 'feat/x', isDraft: false, ...over })
    const held = (prs, branch = 'feat/x') =>
      prsToFinish({ prs, branch }).map((p) => p.number).join(',')
    return [
      ['finish: the own PR blocks', held([pr({})]), '9'],
      ['finish: another branch\'s PR never blocks', held([pr({ headRefName: 'feat/other' })]), ''],
      ['finish: on the default branch nobody\'s PR blocks', held([pr({})], 'main'), ''],
      ['finish: a draft on the own branch never blocks', held([pr({ isDraft: true })]), ''],
      ['finish: only the own PR is held', held([pr({ headRefName: 'feat/other' }), pr({ number: 7 })]), '7'],
      ['finish: no isDraft field is not a draft', held([pr({ isDraft: undefined })]), '9'],
      // #789, 2026-12-17: a worktree pushes HEAD:<session branch>; its PR is that branch's.
      ['finish: a branch pushed under another name finds its PR', held([pr({ headRefName: remoteBranchName('worktree-x', 'origin/feat/x') })], 'feat/x'), '9'],
      ['finish: the pushed name is the upstream\'s', remoteBranchName('worktree-x', 'origin/claude/s-1'), 'claude/s-1'],
      ['finish: no upstream keeps the local name', remoteBranchName('feat/x', null), 'feat/x'],
      ['finish: an upstream off origin keeps the local name', remoteBranchName('feat/x', 'fork/feat/y'), 'feat/x'],
      ['finish: a branch tracking the default branch keeps the local name', remoteBranchName('feat/x', 'origin/main', 'main'), 'feat/x'],
    ]
  })(),
]
for (const [name, actual, expected] of gateCases) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passes += 1
    logPass(`  PASS  ${name}`)
  } else {
    failures += 1
    console.log(`  FAIL  ${name}`)
    console.log(`          expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

/* ------------------------------------------------------------------ *
 * Git-state guards.
 *
 * The default-branch commit guard and the Stop hook read real git state, so
 * they are exercised against scratch repositories rather than mocked. Each
 * scenario builds a bare "origin", clones it, and puts the clone into the state
 * under test.
 * ------------------------------------------------------------------ */

import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync, utimesSync } from 'node:fs'

/** How many settings.json-coverage assertions ran; set by the meta block below. */
let metaCoverageCount
import { tmpdir } from 'node:os'

function g(cwd, ...args) {
  spawnSync('git', args, { cwd, encoding: 'utf8', stdio: 'ignore' })
}

/** A clone with an origin, one commit on the default branch, and origin/HEAD set. */
function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'wt6-hook-'))
  const origin = join(root, 'origin.git')
  const work = join(root, 'work')
  mkdirSync(origin)
  spawnSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'ignore' })
  spawnSync('git', ['clone', origin, work], { stdio: 'ignore' })
  g(work, 'config', 'user.email', 'test@example.com')
  g(work, 'config', 'user.name', 'Hook Test')
  writeFileSync(join(work, 'README.md'), '# scratch\n')
  g(work, 'add', '-A')
  g(work, 'commit', '-m', 'initial')
  g(work, 'push', '-u', 'origin', 'main')
  g(work, 'remote', 'set-head', 'origin', 'main')
  return { root, work }
}

function runIn(cwd, hookPath, payload) {
  const r = spawnSync(process.execPath, [hookPath], {
    cwd,
    input: JSON.stringify(payload ?? {}),
    encoding: 'utf8',
  })
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

/**
 * A second checkout of the scratch repo, on a feature branch, beside `work`.
 * The hooks always run from `work` (on main), which is how they ran in the
 * 2026-09-29 incident: main checkout on `main`, session in a worktree.
 */
const worktreeOf = (w) => join(w, '..', 'wt')
const addFeatureWorktree = (w) => g(w, 'worktree', 'add', '-b', 'feat/wt', worktreeOf(w))
/** The path as Git Bash writes it: `/c/Users/...` on Windows. */
const gitBashPath = (p) =>
  process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase())
    : p
const powershell = (command) => ({ tool_name: 'PowerShell', tool_input: { command } })
const inDir = (payload, cwd) => ({ ...payload, cwd })

/** Payloads may be a function of the scratch checkout, for cases that name its paths. */
const gitScenarios = [
  [
    'Stop: clean and synced on main allows the turn to end',
    () => {},
    STOP,
    {},
    ALLOW,
    null,
  ],
  [
    'Stop: uncommitted changes block the turn',
    (w) => writeFileSync(join(w, 'dirty.txt'), 'x'),
    STOP,
    {},
    BLOCK,
    'uncommitted changes',
  ],
  [
    'Stop: an uncommitted file another active session edited does not block this one',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'peer' })
    },
    STOP,
    { session_id: 'me' },
    ALLOW,
    null,
  ],
  [
    'Stop: an uncommitted file this session edited still blocks while another is active',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      runIn(w, PRE, { ...bash('ls'), session_id: 'peer' })
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'me' })
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: a file both sessions edited still blocks this one',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'peer' })
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'me' })
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: an uncommitted file nobody claims still blocks while another session is active',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      runIn(w, PRE, { ...bash('ls'), session_id: 'peer' })
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: a claim from a session silent for over 30 minutes does not excuse a change',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'peer' })
      const past = new Date(Date.now() - 31 * 60_000)
      const claims = join(w, '.git', 'claude-sessions')
      for (const f of readdirSync(claims)) utimesSync(join(claims, f), past, past)
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: a file edited before /clear still blocks the session after it (same Claude process)',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      process.env.CLAUDE_PID = String(process.pid)
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'before-clear' })
    },
    STOP,
    { session_id: 'after-clear' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: a file another running Claude process edited does not block this one',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      process.env.CLAUDE_PID = String(process.ppid)
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'peer' })
      process.env.CLAUDE_PID = String(process.pid)
    },
    STOP,
    { session_id: 'me' },
    ALLOW,
    null,
  ],
  [
    'Stop: a claim from a Claude process that has exited does not excuse a change',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      process.env.CLAUDE_PID = String(spawnSync(process.execPath, ['-e', '0']).pid)
      runIn(w, PRE, { ...edit(join(w, 'dirty.txt')), session_id: 'peer' })
      process.env.CLAUDE_PID = String(process.pid)
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'dirty.txt',
  ],
  [
    'Stop: an active other session does not excuse an unpushed commit on a clean tree',
    (w) => {
      runIn(w, PRE, { ...bash('ls'), session_id: 'peer' })
      writeFileSync(join(w, 'committed.txt'), 'x')
      g(w, 'add', '-A')
      g(w, 'commit', '-m', 'local only')
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    'not been pushed',
  ],
  [
    'Stop: a write the PreToolUse hook refused is not claimed by the session that tried it',
    (w) => {
      writeFileSync(join(w, '.env'), 'x')
      runIn(w, PRE, { ...write(join(w, '.env')), session_id: 'peer' })
    },
    STOP,
    { session_id: 'me' },
    BLOCK,
    '.env',
  ],
  [
    'Stop: .claude/.wip suppresses the block',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      mkdirSync(join(w, '.claude'), { recursive: true })
      writeFileSync(join(w, '.claude', '.wip'), '')
    },
    STOP,
    {},
    ALLOW,
    null,
  ],
  [
    'Stop: a .claude/.wip older than 12 h no longer suppresses the block',
    (w) => {
      writeFileSync(join(w, 'dirty.txt'), 'x')
      mkdirSync(join(w, '.claude'), { recursive: true })
      const wip = join(w, '.claude', '.wip')
      writeFileSync(wip, '')
      const old = new Date(Date.now() - 13 * 3_600_000)
      utimesSync(wip, old, old)
    },
    STOP,
    {},
    BLOCK,
    'uncommitted changes',
  ],
  // 2026-11-04: the local merge gate is gone; GitHub's required review check is the gate.
  [
    'PreToolUse: gh pr merge is left to GitHub',
    (w) => g(w, 'checkout', '-b', 'feat/gate'),
    PRE,
    bash('gh pr merge 5 --auto --squash --delete-branch'),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: an MCP merge is left to GitHub',
    (w) => g(w, 'checkout', '-b', 'feat/gate'),
    PRE,
    { tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 5 } },
    ALLOW,
    null,
  ],
  [
    'Stop: unpushed commits on main block the turn',
    (w) => {
      writeFileSync(join(w, 'a.txt'), 'a')
      g(w, 'add', '-A')
      g(w, 'commit', '-m', 'direct to main')
    },
    STOP,
    {},
    BLOCK,
    'have not been pushed',
  ],
  [
    'Stop: unpushed commits on a feature branch block the turn',
    (w) => {
      g(w, 'checkout', '-b', 'feat/x')
      writeFileSync(join(w, 'a.txt'), 'a')
      g(w, 'add', '-A')
      g(w, 'commit', '-m', 'work')
    },
    STOP,
    {},
    BLOCK,
    'unpushed commit',
  ],
  [
    // 2026-11-03: a branch cut from main's tip, no upstream, read 6 merged commits as
    // unpushed because the local origin/main ref was older than the remote.
    'Stop: commits already on the remote default branch are not unpushed when the local ref is stale',
    (w) => {
      writeFileSync(join(w, 'a.txt'), 'a')
      g(w, 'add', '-A')
      g(w, 'commit', '-m', 'merged on the remote')
      g(w, 'push', 'origin', 'main')
      g(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD~1')
      g(w, 'checkout', '-b', 'feat/stale-ref')
    },
    STOP,
    {},
    ALLOW,
    null,
  ],
  [
    'PreToolUse: git commit on the default branch is blocked',
    () => {},
    PRE,
    bash('git commit -m "x"'),
    BLOCK,
    'default branch',
  ],
  [
    'PreToolUse: git commit on a feature branch is allowed',
    (w) => g(w, 'checkout', '-b', 'feat/y'),
    PRE,
    bash('git commit -m "x"'),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: git commit --amend on the default branch is still blocked',
    () => {},
    PRE,
    bash('git commit --amend --no-edit'),
    BLOCK,
    'default branch',
  ],

  // ---- the commit's own directory decides, not the hook's ------------------
  [
    'PreToolUse: cd into a feature worktree, then commit, is allowed',
    addFeatureWorktree,
    PRE,
    (w) => bash(`cd "${worktreeOf(w)}" && git commit -m "x"`),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: cd by a Git Bash /c/... path into a feature worktree is allowed',
    addFeatureWorktree,
    PRE,
    (w) => bash(`cd ${gitBashPath(worktreeOf(w))} && git commit -m "x"`),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: git -C a feature worktree commit is allowed',
    addFeatureWorktree,
    PRE,
    (w) => bash(`git -C "${worktreeOf(w)}" commit -m "x"`),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: a session whose cwd is a feature worktree may commit',
    addFeatureWorktree,
    PRE,
    (w) => inDir(bash('git commit -m "x"'), worktreeOf(w)),
    ALLOW,
    null,
  ],
  [
    'PreToolUse: from a feature worktree, cd into a checkout on main and commit is blocked',
    addFeatureWorktree,
    PRE,
    (w) => inDir(bash(`cd "${w}" && git commit -m "x"`), worktreeOf(w)),
    BLOCK,
    'default branch',
  ],
  [
    'PreToolUse: from a feature worktree, git -C a checkout on main is blocked',
    addFeatureWorktree,
    PRE,
    (w) => inDir(bash(`git -C "${w}" commit -m "x"`), worktreeOf(w)),
    BLOCK,
    'default branch',
  ],
  [
    'PreToolUse: a cd written inside the commit message is not followed',
    addFeatureWorktree,
    PRE,
    (w) => bash(`git commit -m "cd ${worktreeOf(w)} ; git commit"`),
    BLOCK,
    'default branch',
  ],

  // ---- PowerShell commits are checked too ----------------------------------
  [
    'PreToolUse: a PowerShell commit on the default branch is blocked',
    () => {},
    PRE,
    powershell('git commit -m "x"'),
    BLOCK,
    'default branch',
  ],
  [
    'PreToolUse: PowerShell Set-Location into a feature worktree, then commit, is allowed',
    addFeatureWorktree,
    PRE,
    (w) => powershell(`Set-Location "${worktreeOf(w)}"; git commit -m "x"`),
    ALLOW,
    null,
  ],
  [
    'inert: PowerShell here-string commit message naming drizzle-kit push is allowed',
    (w) => g(w, 'checkout', '-b', 'feat/inert-ps'),
    PRE,
    powershell("git commit -m @'\nfix: block drizzle-kit push properly\n'@"),
    ALLOW,
    null,
  ],

  // ---- the Stop hook reads the session's checkout too ----------------------
  [
    'Stop: unpushed commits in the session\'s worktree block the turn',
    (w) => {
      addFeatureWorktree(w)
      const wt = worktreeOf(w)
      writeFileSync(join(wt, 'a.txt'), 'a')
      g(wt, 'add', '-A')
      g(wt, 'commit', '-m', 'work in a worktree')
    },
    STOP,
    (w) => ({ cwd: worktreeOf(w) }),
    BLOCK,
    'unpushed commit',
  ],

  // ---- prose about a forbidden command is not that command ----------------
  // The first real commit under these hooks was blocked by its own commit
  // message, which described the drizzle-kit guard. These run on a feature
  // branch so the default-branch guard is not what is being measured.
  [
    'inert: commit message naming drizzle-kit push is allowed',
    (w) => g(w, 'checkout', '-b', 'feat/inert-a'),
    PRE,
    bash("git commit -m 'fix: block drizzle-kit push properly'"),
    ALLOW,
    null,
  ],
  [
    'inert: heredoc commit body naming rm -rf and DROP TABLE is allowed',
    (w) => g(w, 'checkout', '-b', 'feat/inert-b'),
    PRE,
    bash("git commit -F - <<'EOF'\nfix: guard rm -rf and DROP TABLE\nEOF"),
    ALLOW,
    null,
  ],
  [
    'inert: unterminated heredoc body is allowed',
    (w) => g(w, 'checkout', '-b', 'feat/inert-c'),
    PRE,
    bash("git commit -F - <<'EOF'\nnotes about drizzle-kit push"),
    ALLOW,
    null,
  ],
]

for (const [name, setup, hook, payload, expectedCode, fragment] of gitScenarios) {
  const { root, work } = makeRepo()
  try {
    setup(work)
    const result = runIn(work, hook, typeof payload === 'function' ? payload(work) : payload)
    const codeOk = result.code === expectedCode
    const fragmentOk = fragment ? result.out.includes(fragment) : true
    if (codeOk && fragmentOk) {
      passes += 1
      logPass(`  PASS  ${name}`)
    } else {
      failures += 1
      console.log(`  FAIL  ${name}`)
      if (!codeOk) console.log(`          expected exit ${expectedCode}, got ${result.code}`)
      if (!fragmentOk) console.log(`          expected output to contain: ${fragment}`)
      if (result.out.trim()) console.log(`          output: ${result.out.trim().slice(0, 300)}`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
    delete process.env.CLAUDE_PID
  }
}


/* ------------------------------------------------------------------ *
 * SessionStart context injection.
 *
 * This hook cannot block anything, so the property under test is not an exit
 * code: it is that the JSON is well formed, that the state it reports is the
 * state the repo is actually in, and that it never fails loudly. A SessionStart
 * hook that throws costs a whole session.
 * ------------------------------------------------------------------ */

/** The `.claude` directory the pause flag lives in. */
function withClaudeDir(work) {
  mkdirSync(join(work, '.claude'), { recursive: true })
}

const sessionScenarios = [
  [
    'SessionStart: warns when .claude/.wip exists',
    (w) => {
      withClaudeDir(w)
      writeFileSync(join(w, '.claude', '.wip'), '')
    },
    (out) => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
      return ctx.includes('.claude/.wip exists') ? null : 'did not report the pause flag'
    },
  ],
  [
    'SessionStart: emits valid JSON naming the current branch',
    (w) => {
      g(w, 'checkout', '-b', 'feat/session-a')
      withClaudeDir(w)
    },
    (out) => {
      const parsed = JSON.parse(out)
      const ctx = parsed.hookSpecificOutput.additionalContext
      if (parsed.hookSpecificOutput.hookEventName !== 'SessionStart') return 'wrong hookEventName'
      if (!ctx.includes('feat/session-a')) return 'did not name the current branch'
      return null
    },
  ],
  [
    'SessionStart: warns when another session is working in this checkout',
    (w) => {
      withClaudeDir(w)
      runIn(w, PRE, { ...bash('ls'), session_id: 'peer-session' })
    },
    (out) => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
      return ctx.includes('Another Claude session') && ctx.includes('EnterWorktree')
        ? null
        : 'did not warn about the other session'
    },
  ],
  [
    'SessionStart: no other-session warning when none has been active',
    (w) => withClaudeDir(w),
    (out) => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
      return ctx.includes('Another Claude session') ? 'warned about a session that does not exist' : null
    },
  ],
  [
    'SessionStart: flags the default branch as a place not to commit',
    (w) => withClaudeDir(w),
    (out) => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
      return ctx.includes('DEFAULT BRANCH') ? null : 'did not flag the default branch'
    },
  ],
  [
    'SessionStart: reports uncommitted changes rather than claiming clean',
    (w) => {
      withClaudeDir(w)
      writeFileSync(join(w, 'dirty.txt'), 'x')
    },
    (out) => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
      if (ctx.includes('working tree: clean')) return 'claimed a dirty tree was clean'
      return ctx.includes('dirty.txt') ? null : 'did not list the changed file'
    },
  ],
]

/**
 * A `gh` that answers the two Actions endpoints a session could ask: the CI
 * workflow's last run on main is red, and a newer run of another workflow is
 * green. Everything else fails, as `gh` does with no network. POSIX only:
 * Node on Windows will not run a shell script by name.
 */
function fakeGh(ciRun, newestRun) {
  const dir = mkdtempSync(join(tmpdir(), 'wt6-gh-'))
  const reply = (run) => JSON.stringify({ workflow_runs: [run] })
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh\ncase "$*" in\n  *actions/workflows/ci.yml/runs*) echo '${reply(ciRun)}' ;;\n` +
      `  *actions/runs*) echo '${reply(newestRun)}' ;;\n  *) exit 1 ;;\nesac\n`,
    { mode: 0o755 },
  )
  return dir
}
const ghRun = (conclusion, title) => ({ status: 'completed', conclusion, display_title: title, html_url: 'https://x/1' })

if (process.platform !== 'win32') {
  sessionScenarios.push(
    [
      'SessionStart: a red ci on main shows even under a newer green run of another workflow',
      (w) => withClaudeDir(w),
      (out) => {
        const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
        return ctx.includes('CI on main is FAILURE') && ctx.includes('the broken one') ? null : 'did not report the red ci run'
      },
      {},
      () => fakeGh(ghRun('failure', 'the broken one'), ghRun('success', 'nightly')),
    ],
    [
      'SessionStart: a green ci on main is not blamed for another workflow failing',
      (w) => withClaudeDir(w),
      (out) => {
        const ctx = JSON.parse(out).hookSpecificOutput.additionalContext
        return ctx.includes('CI on main: green') ? null : 'did not report ci as green'
      },
      {},
      () => fakeGh(ghRun('success', 'fine'), ghRun('failure', 'nightly')),
    ],
  )
}

for (const [name, setup, assertion, extra, makeGh] of sessionScenarios) {
  const ghDir = makeGh ? makeGh() : null
  const { root, work } = makeRepo()
  try {
    setup(work)
    const r = spawnSync(process.execPath, [SESSION_START], {
      cwd: work,
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', ...extra }),
      encoding: 'utf8',
      ...(ghDir === null ? {} : { env: { ...process.env, PATH: `${ghDir}:${process.env.PATH}` } }),
    })
    let problem = null
    if (r.status !== ALLOW) problem = 'exited ' + r.status + ', must always exit 0'
    else if ((r.stderr ?? '').trim()) problem = 'wrote to stderr: ' + r.stderr.trim().slice(0, 200)
    else {
      try {
        problem = assertion(r.stdout ?? '')
      } catch (err) {
        problem = 'output was not the expected JSON: ' + err.message
      }
    }
    if (problem === null) {
      passes += 1
      logPass('  PASS  ' + name)
    } else {
      failures += 1
      console.log('  FAIL  ' + name)
      console.log('          ' + problem)
    }
  } finally {
    if (ghDir !== null) rmSync(ghDir, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  }
}

/* ------------------------------------------------------------------ *
 * Categorical guard: every hook settings.json registers is exercised here.
 *
 * The failure this repo keeps repeating is not a broken guard, it is a guard
 * that nothing runs. Four project hooks were dead for their whole lives because
 * they shelled out to a python3 that does not exist here, and "check:hooks"
 * itself was absent from CI during the window it was failing on main.
 *
 * Fixing instances does not fix the category. So: if settings.json points at a
 * hook script that no scenario above executes, this fails, and because CI runs
 * check:hooks the PR cannot merge. Adding an untested hook stops being possible.
 * ------------------------------------------------------------------ */
{
  const basename = (h) => h.replace(/\\/g, '/').split('/').pop()
  const exercised = new Set(
    [...cases.map((c) => c[1]), ...gitScenarios.map((c) => c[2]), SESSION_START].map(basename),
  )

  let settings
  try {
    settings = JSON.parse(readFileSync(join(here, '..', 'settings.json'), 'utf8'))
  } catch (err) {
    failures += 1
    console.log('  FAIL  [meta] .claude/settings.json could not be read: ' + err.message)
    settings = { hooks: {} }
  }

  const registered = new Set()
  for (const entries of Object.values(settings.hooks ?? {})) {
    for (const entry of entries ?? []) {
      for (const h of entry.hooks ?? []) {
        for (const m of String(h.command ?? '').matchAll(/([A-Za-z0-9._-]+\.mjs)/g)) {
          registered.add(m[1])
        }
      }
    }
  }

  if (registered.size === 0) {
    failures += 1
    console.log('  FAIL  [meta] settings.json registers no hooks — that cannot be right')
  }

  for (const hook of [...registered].sort()) {
    if (exercised.has(hook)) {
      passes += 1
      logPass('  PASS  [meta] ' + hook + ' is registered and exercised')
    } else {
      failures += 1
      console.log('  FAIL  [meta] settings.json registers ' + hook + ', but no scenario runs it')
      console.log('          Add coverage before merging. An untested hook is a dead hook.')
    }
  }

  metaCoverageCount = registered.size === 0 ? 1 : registered.size
}

/* ------------------------------------------------------------------ *
 * Scoped rule files load only when Claude reads or edits a file matching
 * their `paths:` globs. A glob that matches nothing is a rule that never
 * loads, and broken frontmatter makes a rule load everywhere; neither shows
 * up anywhere else. Every glob must match at least one tracked file.
 * ------------------------------------------------------------------ */
let ruleCount = 0
{
  const rulesDir = join(here, '..', 'rules')
  const tracked = (spawnSync('git', ['ls-files'], { cwd: join(here, '..', '..'), encoding: 'utf8' }).stdout ?? '')
    .split('\n')
    .filter(Boolean)
  /** `**`, `*`, `?` and `{a,b}` — the subset the rule files use. */
  const globToRegExp = (glob) => {
    let re = ''
    for (let i = 0; i < glob.length; i += 1) {
      const c = glob[i]
      if (c === '*' && glob[i + 1] === '*') {
        re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'
        i += glob[i + 2] === '/' ? 2 : 1
      } else if (c === '*') re += '[^/]*'
      else if (c === '?') re += '[^/]'
      else if (c === '{') re += '(?:'
      else if (c === '}') re += ')'
      else if (c === ',') re += '|'
      else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
    }
    return new RegExp(`^${re}$`)
  }
  for (const file of readdirSync(rulesDir).filter((f) => f.endsWith('.md')).sort()) {
    const text = readFileSync(join(rulesDir, file), 'utf8')
    if (!text.startsWith('---')) continue // unscoped: loads everywhere by design
    ruleCount += 1
    const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
    const globs = fm ? [...fm[1].matchAll(/^\s*-\s*"([^"]+)"\s*$/gm)].map((m) => m[1]) : []
    const problems = []
    if (!fm || !/^paths:\s*$/m.test(fm[1]) || globs.length === 0) problems.push('frontmatter has no paths: list')
    for (const g of globs) {
      const re = globToRegExp(g)
      if (!tracked.some((f) => re.test(f))) problems.push(`"${g}" matches no tracked file`)
    }
    if (problems.length === 0) {
      passes += 1
      logPass(`  PASS  [rules] ${file}: ${globs.length} path globs, each matches a tracked file`)
    } else {
      failures += 1
      console.log(`  FAIL  [rules] ${file}`)
      for (const p of problems) console.log(`          ${p}`)
    }
  }
}

const total =
  cases.length + gateCases.length + gitScenarios.length + sessionScenarios.length + metaCoverageCount + ruleCount
console.log('')
console.log(`  ${passes} passed, ${failures} failed, ${total} total`)

if (failures > 0) {
  console.log('')
  console.log('  A failing guard means the hook does not do what settings.json claims.')
  process.exit(1)
}
