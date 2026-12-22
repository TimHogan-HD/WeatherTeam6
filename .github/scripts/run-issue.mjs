#!/usr/bin/env node
/**
 * Keeps one issue per scheduled workflow: opened on the first run that did not
 * succeed, commented on by the next ones, closed by the next that does.
 *
 * Run from a job of its own (`needs:` the real one, `if: always()`), because a job
 * that hits its time limit is cancelled along with every step that would have
 * reported it. RESULT is that job's `needs.<job>.result`; anything but `success`
 * counts as a failure, an unknown or empty value included.
 *
 * Environment: RESULT, TITLE, BODY (what a failure means), DETAIL (optional, from
 * the run), RUN_URL, GITHUB_REPOSITORY, GH_TOKEN with `issues: write`.
 */

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/**
 * The GitHub calls to make, in order, as `gh api` method, path and fields.
 * `openIssues` is the repository's open issues; only this title, opened by the
 * workflow's own account, is ours to touch.
 */
export function plan({ result, title, body, detail, runUrl, openIssues }) {
  const ours = openIssues.filter((i) => i.title === title && i.user?.login === 'github-actions[bot]' && !i.pull_request)
  if (result === 'success') {
    return ours.flatMap(({ number }) => [
      ['POST', `issues/${number}/comments`, { body: `The next scheduled run passed: ${runUrl}. Closing.` }],
      ['PATCH', `issues/${number}`, { state: 'closed', state_reason: 'completed' }],
    ])
  }
  const how = { failure: 'failed', cancelled: 'was cancelled or ran out of time' }[result] ?? `did not finish (${result || 'no result'})`
  const text = [`The scheduled run ${how}: ${runUrl}`, body, detail].filter(Boolean).join('\n\n')
  return ours.length > 0 ? [['POST', `issues/${ours[0].number}/comments`, { body: text }]] : [['POST', 'issues', { title, body: text }]]
}

function gh(method, path, fields = {}) {
  const args = ['api', '-X', method, `repos/${process.env.GITHUB_REPOSITORY}/${path}`]
  for (const [key, value] of Object.entries(fields)) args.push('-f', `${key}=${value}`)
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { RESULT, TITLE, BODY, DETAIL, RUN_URL } = process.env
  if (!TITLE || !RUN_URL) throw new Error('TITLE and RUN_URL are required')
  const openIssues = gh('GET', 'issues', { state: 'open', creator: 'github-actions[bot]', per_page: '100' })
  const calls = plan({ result: RESULT, title: TITLE, body: BODY, detail: DETAIL, runUrl: RUN_URL, openIssues })
  for (const [method, path, fields] of calls) {
    gh(method, path, fields)
    console.log(`${method} ${path}`)
  }
  if (calls.length === 0) console.log('The run passed and no issue is open.')
}
