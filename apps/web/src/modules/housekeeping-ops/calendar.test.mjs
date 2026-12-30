import assert from 'node:assert/strict'
import test from 'node:test'
import { addMonths, monthGrid, occurrencesBetween, overdueDate } from './calendar.ts'

const activity = (changes) => ({ scheduled_date: '2027-01-31', recurrence: 'none', recurrence_until: null, completed_dates: [], ...changes })

test('monthly on the 31st uses the last day of shorter months and returns to the 31st', () => {
  assert.deepEqual(occurrencesBetween(activity({ recurrence: 'monthly' }), '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  assert.equal(addMonths('2027-11-30', 3), '2028-02-29')
})

test('weekly crosses the clock change without drifting', () => {
  assert.deepEqual(occurrencesBetween(activity({ scheduled_date: '2027-03-22', recurrence: 'weekly' }), '2027-03-25', '2027-04-06'), ['2027-03-29', '2027-04-05'])
})

test('a series stops at its end date', () => {
  assert.deepEqual(occurrencesBetween(activity({ recurrence: 'quarterly', recurrence_until: '2027-04-30' }), '2027-01-01', '2028-12-31'), ['2027-01-31', '2027-04-30'])
})

test('a completed date survives moving the series', () => {
  assert.deepEqual(occurrencesBetween(activity({ scheduled_date: '2027-03-10', recurrence: 'monthly', completed_dates: ['2027-02-05'] }), '2027-02-01', '2027-03-31'), ['2027-02-05', '2027-03-10'])
})

test('overdue is the latest missed occurrence, and today is not late yet', () => {
  const weekly = activity({ scheduled_date: '2027-03-01', recurrence: 'weekly' })
  assert.equal(overdueDate(weekly, '2027-03-20'), '2027-03-15')
  assert.equal(overdueDate({ ...weekly, completed_dates: ['2027-03-15'] }, '2027-03-20'), null)
  assert.equal(overdueDate(weekly, '2027-03-01'), null)
  assert.equal(overdueDate(activity({ completed_dates: ['2027-01-31'] }), '2027-03-01'), null)
})

test('the month grid is whole weeks from Monday', () => {
  const days = monthGrid('2026-12')
  assert.equal(days[0], '2026-11-30')
  assert.equal(days.at(-1), '2027-01-03')
  assert.equal(days.length % 7, 0)
})
