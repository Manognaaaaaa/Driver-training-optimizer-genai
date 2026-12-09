import { describe, expect, it } from 'vitest'
import { outboxStatusText } from './calendarSync'

describe('calendar outbox wording', () => {
  it('describes each state in plain words', () => {
    expect(outboxStatusText({ status: 'pending', note: null, attempts: 0, error: null })).toBe('Waiting to send')
    expect(outboxStatusText({ status: 'done', note: 'dry_run', attempts: 0, error: null })).toBe('Dry run: logged, not sent')
    expect(outboxStatusText({ status: 'done', note: null, attempts: 1, error: null })).toBe('Sent')
    expect(outboxStatusText({ status: 'done', note: null, attempts: 3, error: null })).toBe('Sent after 3 tries')
    expect(outboxStatusText({ status: 'failed', note: null, attempts: 5, error: 'Google Calendar 500' }))
      .toBe('Failed after 5 tries: Google Calendar 500')
    expect(outboxStatusText({ status: 'done', note: 'skipped: the session was cancelled', attempts: 0, error: null }))
      .toMatch(/^Skipped/)
  })
})
