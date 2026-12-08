'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { calculateStreaks, toLocalDateKey } = require('./date-utils.ts')

test('toLocalDateKey preserves date-only values and rejects invalid dates', () => {
  assert.equal(toLocalDateKey('2026-03-08'), '2026-03-08')
  assert.equal(toLocalDateKey('2026-02-30'), null)
  assert.equal(toLocalDateKey('not-a-date'), null)
})

test('toLocalDateKey uses local calendar fields for Date values', () => {
  const value = new Date(2026, 2, 8, 23, 30)
  assert.equal(toLocalDateKey(value), '2026-03-08')
})

test('calculateStreaks counts unique consecutive calendar days across DST', () => {
  const previousTimezone = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    const entries = [
      { date: new Date('2026-03-10T03:30:00Z'), completed: true },
      { date: new Date('2026-03-08T05:15:00Z'), completed: true },
      { date: new Date('2026-03-10T02:00:00Z'), completed: true },
    ]

    assert.deepEqual(calculateStreaks(entries, new Date('2026-03-10T16:00:00Z')), {
      currentStreak: 2,
      longestStreak: 2,
      totalCompleted: 2,
    })
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ
    else process.env.TZ = previousTimezone
  }
})

test('calculateStreaks counts consecutive calendar days across the fall DST transition', () => {
  const previousTimezone = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    const entries = [
      { date: new Date('2026-11-02T06:30:00Z'), completed: true },
      { date: new Date('2026-11-01T05:30:00Z'), completed: true },
    ]
    assert.deepEqual(calculateStreaks(entries, new Date('2026-11-03T17:00:00Z')), {
      currentStreak: 2,
      longestStreak: 2,
      totalCompleted: 2,
    })
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ
    else process.env.TZ = previousTimezone
  }
})

test('calculateStreaks includes a completion today in the current streak', () => {
  const entries = [
    { date: '2026-05-20', completed: true },
    { date: '2026-05-19', completed: true },
  ]
  assert.deepEqual(calculateStreaks(entries, new Date(2026, 4, 20, 12)), {
    currentStreak: 2,
    longestStreak: 2,
    totalCompleted: 2,
  })
})

test('calculateStreaks keeps a current streak that ended yesterday', () => {
  const entries = [
    { date: '2026-05-19', completed: true },
    { date: '2026-05-18', completed: true },
  ]
  assert.deepEqual(calculateStreaks(entries, new Date(2026, 4, 20, 12)), {
    currentStreak: 2,
    longestStreak: 2,
    totalCompleted: 2,
  })
})

test('calculateStreaks returns zero metrics for empty and incomplete histories', () => {
  const referenceDate = new Date(2026, 4, 20, 12)
  assert.deepEqual(calculateStreaks([], referenceDate), {
    currentStreak: 0,
    longestStreak: 0,
    totalCompleted: 0,
  })
  assert.deepEqual(calculateStreaks([
    { date: '2026-05-20', completed: false },
    { date: 'not-a-date', completed: true },
  ], referenceDate), {
    currentStreak: 0,
    longestStreak: 0,
    totalCompleted: 0,
  })
})

test('calculateStreaks excludes future-only completions from the current streak', () => {
  assert.deepEqual(calculateStreaks([
    { date: '2026-05-21', completed: true },
    { date: '2026-05-22', completed: true },
  ], new Date(2026, 4, 20, 12)), {
    currentStreak: 0,
    longestStreak: 2,
    totalCompleted: 2,
  })
})

test('calculateStreaks ends a run at a missed day and excludes future days from current streak', () => {
  const entries = [
    { date: '2026-04-12', completed: true },
    { date: '2026-04-10', completed: true },
    { date: '2026-04-09', completed: true },
  ]

  assert.deepEqual(calculateStreaks(entries, new Date(2026, 3, 12, 12)), {
    currentStreak: 1,
    longestStreak: 2,
    totalCompleted: 3,
  })
})
