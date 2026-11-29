import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isoToZonedLocal, zonedLocalToIso } from './zonedDateTime.ts'

describe('zonedDateTime', () => {
  it('shows an ISO instant as Europe/Rome wall-clock time, winter (CET, UTC+1)', () => {
    assert.equal(isoToZonedLocal('2026-01-15T10:00:00.000Z', 'Europe/Rome'), '2026-01-15T11:00')
  })

  it('shows an ISO instant as Europe/Rome wall-clock time, summer (CEST, UTC+2)', () => {
    assert.equal(isoToZonedLocal('2026-07-15T10:00:00.000Z', 'Europe/Rome'), '2026-07-15T12:00')
  })

  it('parses a Europe/Rome wall-clock string back to the correct UTC instant, winter', () => {
    assert.equal(zonedLocalToIso('2026-01-15T11:00', 'Europe/Rome'), '2026-01-15T10:00:00.000Z')
  })

  it('parses a Europe/Rome wall-clock string back to the correct UTC instant, summer', () => {
    assert.equal(zonedLocalToIso('2026-07-15T12:00', 'Europe/Rome'), '2026-07-15T10:00:00.000Z')
  })

  it('round-trips through both conversions', () => {
    const iso = '2026-03-02T08:30:00.000Z'
    assert.equal(zonedLocalToIso(isoToZonedLocal(iso, 'Europe/Rome'), 'Europe/Rome'), iso)
  })

  it('is a passthrough for UTC itself', () => {
    assert.equal(isoToZonedLocal('2026-01-15T10:00:00.000Z', 'UTC'), '2026-01-15T10:00')
    assert.equal(zonedLocalToIso('2026-01-15T10:00', 'UTC'), '2026-01-15T10:00:00.000Z')
  })

  it('handles a different IANA zone (not a round-hour UTC offset), New York', () => {
    // America/New_York is UTC-5 in January -- no half/quarter-hour offset
    // to confuse with Europe/Rome's, just a different hour arithmetic.
    assert.equal(isoToZonedLocal('2026-01-15T10:00:00.000Z', 'America/New_York'), '2026-01-15T05:00')
    assert.equal(zonedLocalToIso('2026-01-15T05:00', 'America/New_York'), '2026-01-15T10:00:00.000Z')
  })
})
