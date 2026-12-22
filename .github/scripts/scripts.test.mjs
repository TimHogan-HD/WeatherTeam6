/** `npm run check:ci-scripts`: what the workflows' own scripts decide. */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { databaseChecks } from './database-checks.mjs'
import { plan } from './run-issue.mjs'

const run = { title: 'Nightly UI check failed', body: 'What it means.', detail: '', runUrl: 'https://x/1' }
const bot = { login: 'github-actions[bot]' }
const issue = { number: 7, title: run.title, user: bot }

test('a check nobody listed runs, and one with a reason does not', () => {
  const scripts = { 'check:new': 'x', 'check:live': 'x', 'check:tape': 'x', test: 'x' }
  assert.deepEqual(databaseChecks(scripts, { live: 'why' }, { tape: '--replay' }), ['check:new', 'check:tape --replay'])
})

test('a name that is no longer a script stops the job', () => {
  assert.throws(() => databaseChecks({ 'check:new': 'x' }, { gone: 'why' }, {}), /gone/)
  assert.throws(() => databaseChecks({}, {}, {}), /no database checks/)
})

test('the real lists match apps/api/package.json', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../apps/api/package.json', import.meta.url), 'utf8'))
  assert.ok(databaseChecks(scripts).includes('check:weather-runs'))
})

test('the first bad run opens an issue, whatever kind of bad it was', () => {
  for (const result of ['failure', 'cancelled', 'skipped', '', undefined]) {
    const calls = plan({ ...run, result, openIssues: [] })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].slice(0, 2), ['POST', 'issues'])
    assert.match(calls[0][2].body, /https:\/\/x\/1/)
  }
})

test('the next bad run comments on it, and carries the detail', () => {
  const [call, ...rest] = plan({ ...run, result: 'failure', detail: 'IEM timed out', openIssues: [issue] })
  assert.deepEqual(rest, [])
  assert.equal(call[1], 'issues/7/comments')
  assert.match(call[2].body, /IEM timed out/)
})

test('a good run closes it, and does nothing when none is open', () => {
  const calls = plan({ ...run, result: 'success', openIssues: [issue] })
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [['POST', 'issues/7/comments'], ['PATCH', 'issues/7']])
  assert.equal(calls[1][2].state, 'closed')
  assert.deepEqual(plan({ ...run, result: 'success', openIssues: [] }), [])
})

test('an issue a person opened, or one with another title, is left alone', () => {
  const others = [{ ...issue, user: { login: 'someone' } }, { ...issue, title: 'Another' }]
  assert.deepEqual(plan({ ...run, result: 'success', openIssues: others }), [])
})
