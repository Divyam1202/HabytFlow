/**
 * Pure validation functions for HabytFlow user state synchronisation.
 *
 * These functions are shared between the API route and client-side logic.
 * They contain no side effects and no database dependencies, making them
 * safe to unit test in isolation.
 */

const DEFAULT_PREVIEW_HABIT_NAMES = ['Gym', 'Reading', 'Touch Grass', 'Skincare', 'Digital Detox']

type StateRecord = Record<string, unknown>

export type { StateRecord }

function asRecord(value: unknown): StateRecord {
  return typeof value === 'object' && value !== null ? value as StateRecord : {}
}

function hasNumericValue(value: unknown) {
  return typeof value === 'number' && value > 0
}

export function hasTrackedState(state: unknown) {
  const record = asRecord(state)
  const activity = asRecord(record.todayActivity)
  const nutrition = asRecord(record.todayNutrition)
  const gridData = Array.isArray(record.gridData) ? record.gridData : []
  const heatmapData = Array.isArray(record.heatmapData) ? record.heatmapData : []
  const todayHabits = Array.isArray(record.todayHabits) ? record.todayHabits : []
  const legacyHabits = Array.isArray(record.habits) ? record.habits : []
  const sportsLog = Array.isArray(activity.sportsLog) ? activity.sportsLog : []

  return (
    gridData.length > 0 ||
    legacyHabits.length > 0 ||
    heatmapData.some((day) => hasNumericValue(asRecord(day).count)) ||
    todayHabits.length > 0 ||
    sportsLog.length > 0 ||
    hasNumericValue(nutrition.hydration) ||
    hasNumericValue(nutrition.calories) ||
    hasNumericValue(nutrition.protein) ||
    hasNumericValue(nutrition.carbs)
  )
}

export function isDefaultPreviewGrid(gridData: unknown) {
  if (!Array.isArray(gridData) || gridData.length !== DEFAULT_PREVIEW_HABIT_NAMES.length) return false
  const names = gridData.map((habit) => asRecord(habit).name)
  return DEFAULT_PREVIEW_HABIT_NAMES.every((name, index) => names[index] === name)
}

export function isUnsafeOverwrite(existingState: unknown, incomingState: unknown) {
  if (!existingState) return false
  if (hasTrackedState(existingState) && !hasTrackedState(incomingState)) return true

  const existingGrid = asRecord(existingState).gridData
  const incomingGrid = asRecord(incomingState).gridData
  if (!isDefaultPreviewGrid(existingGrid) && isDefaultPreviewGrid(incomingGrid)) return true

  return false
}

export { DEFAULT_PREVIEW_HABIT_NAMES, asRecord, hasNumericValue }
