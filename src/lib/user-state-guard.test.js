'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  isUnsafeOverwrite,
  hasTrackedState,
  isDefaultPreviewGrid,
} = require('./user-state-guard.ts')

const DEFAULT_PREVIEW_GRID = [
  { id: 1, name: 'Gym', category: '🏋️ Health', time: '18:00', days: [] },
  { id: 2, name: 'Reading', category: '🧠 Growth', time: '21:30', days: [] },
  { id: 3, name: 'Touch Grass', category: '🌳 Nature', time: '17:00', days: [] },
  { id: 4, name: 'Skincare', category: '✨ Self-care', time: '22:00', days: [] },
  { id: 5, name: 'Digital Detox', category: '📱 Mindset', time: '20:00', days: [] },
]

test('hasTrackedState returns true for state with gridData', () => {
  assert.equal(hasTrackedState({ gridData: [{ id: 1, name: 'Gym' }] }), true)
})

test('hasTrackedState returns true for state with todayHabits', () => {
  assert.equal(hasTrackedState({ todayHabits: [1, 2] }), true)
})

test('hasTrackedState returns true for state with heatmap count', () => {
  assert.equal(hasTrackedState({ heatmapData: [{ id: 0, count: 5 }] }), true)
})

test('hasTrackedState returns true for state with nutrition values', () => {
  assert.equal(hasTrackedState({ todayNutrition: { hydration: 500 } }), true)
})

test('hasTrackedState returns true for state with activity sportsLog', () => {
  assert.equal(
    hasTrackedState({ todayActivity: { sportsLog: [{ id: '1', name: 'Run', duration: 1 }] } }),
    true
  )
})

test('hasTrackedState returns false for empty state', () => {
  assert.equal(hasTrackedState({}), false)
  assert.equal(hasTrackedState(null), false)
  assert.equal(hasTrackedState(undefined), false)
})

test('isDefaultPreviewGrid returns true for default preview habits', () => {
  assert.equal(isDefaultPreviewGrid(DEFAULT_PREVIEW_GRID), true)
})

test('isDefaultPreviewGrid returns false for wrong length', () => {
  assert.equal(isDefaultPreviewGrid([DEFAULT_PREVIEW_GRID[0]]), false)
})

test('isDefaultPreviewGrid returns false for different names', () => {
  const different = DEFAULT_PREVIEW_GRID.map((h) => ({ ...h }))
  different[0].name = 'Not Gym'
  assert.equal(isDefaultPreviewGrid(different), false)
})

test('isDefaultPreviewGrid returns false for non-array', () => {
  assert.equal(isDefaultPreviewGrid(null), false)
  assert.equal(isDefaultPreviewGrid('not an array'), false)
})

test('isUnsafeOverwrite returns false when no existing state', () => {
  assert.equal(isUnsafeOverwrite(null, { gridData: [] }), false)
  assert.equal(isUnsafeOverwrite(undefined, { gridData: [] }), false)
})

test('isUnsafeOverwrite returns true when existing has tracked state but incoming is empty', () => {
  const existing = { gridData: [{ id: 1, name: 'Gym' }], todayHabits: [1] }
  const incoming = { gridData: [], todayHabits: [] }
  assert.equal(isUnsafeOverwrite(existing, incoming), true)
})

test('isUnsafeOverwrite returns true when existing is real and incoming is preview grid', () => {
  const existing = { gridData: [{ id: 100, name: 'Custom Habit' }] }
  const incoming = { gridData: DEFAULT_PREVIEW_GRID }
  assert.equal(isUnsafeOverwrite(existing, incoming), true)
})

test('isUnsafeOverwrite returns false when both have tracked state', () => {
  const existing = { gridData: [{ id: 1, name: 'Gym' }], todayHabits: [1] }
  const incoming = { gridData: [{ id: 1, name: 'Gym' }], todayHabits: [1, 2] }
  assert.equal(isUnsafeOverwrite(existing, incoming), false)
})

test('isUnsafeOverwrite returns false when existing is already preview grid', () => {
  const existing = { gridData: DEFAULT_PREVIEW_GRID }
  const incoming = { gridData: DEFAULT_PREVIEW_GRID }
  assert.equal(isUnsafeOverwrite(existing, incoming), false)
})

test('isUnsafeOverwrite returns false when incoming has tracked state', () => {
  const existing = { gridData: [{ id: 1, name: 'Gym' }] }
  const incoming = { gridData: [{ id: 1, name: 'Gym' }], todayHabits: [1] }
  assert.equal(isUnsafeOverwrite(existing, incoming), false)
})
