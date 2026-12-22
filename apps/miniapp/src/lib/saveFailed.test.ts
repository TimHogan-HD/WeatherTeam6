import { describe, expect, it } from 'vitest'
import { ApiError } from './api.js'
import { saveFailedLine } from './saveFailed.js'

describe('saveFailedLine', () => {
  it('blames the connection only when no answer came back', () => {
    expect(saveFailedLine('Couldn’t save.', new TypeError('Failed to fetch'))).toBe(
      'Couldn’t save. Check your connection and try again.',
    )
  })
  it('does not send the reader to their connection when the server answered', () => {
    expect(saveFailedLine('Couldn’t save.', new ApiError(500, 'internal'))).toBe('Couldn’t save. Try again.')
  })
})
