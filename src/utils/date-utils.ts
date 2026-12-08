import { startOfMonth, endOfMonth, eachDayOfInterval } from 'date-fns'

export function getDaysInMonth(date: Date) {
  const start = startOfMonth(date)
  const end = endOfMonth(date)
  return eachDayOfInterval({ start, end })
}

export function toLocalDateKey(value: Date | string): string | null {
  if (typeof value === 'string') {
    const dateOnly = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (dateOnly) {
      const year = Number(dateOnly[1])
      const month = Number(dateOnly[2])
      const day = Number(dateOnly[3])
      const check = new Date(year, month - 1, day)
      if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return null
      return dateOnly[0]
    }
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return null
    value = parsed
  }

  if (Number.isNaN(value.getTime())) return null
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function addCalendarDays(dateKey: string, amount: number): string {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + amount))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function calculateStreaks(
  entries: { date: Date | string, completed: boolean }[],
  referenceDate = new Date()
) {
  const completedDateKeys = [...new Set(entries
    .filter((entry) => entry.completed)
    .map((entry) => toLocalDateKey(entry.date))
    .filter((key): key is string => key !== null))].sort().reverse()

  if (completedDateKeys.length === 0) return { currentStreak: 0, longestStreak: 0, totalCompleted: 0 }

  let longestStreak = 1
  let run = 1
  for (let index = 1; index < completedDateKeys.length; index++) {
    if (addCalendarDays(completedDateKeys[index], 1) === completedDateKeys[index - 1]) {
      run++
      longestStreak = Math.max(longestStreak, run)
    } else {
      run = 1
    }
  }

  const todayKey = toLocalDateKey(referenceDate)!
  const yesterdayKey = addCalendarDays(todayKey, -1)
  let currentStreak = 0
  let cursor = completedDateKeys.includes(todayKey) ? todayKey : yesterdayKey
  if (completedDateKeys.includes(cursor)) {
    const completedSet = new Set(completedDateKeys)
    while (completedSet.has(cursor)) {
      currentStreak++
      cursor = addCalendarDays(cursor, -1)
    }
  }

  return { currentStreak, longestStreak, totalCompleted: completedDateKeys.length }
}
