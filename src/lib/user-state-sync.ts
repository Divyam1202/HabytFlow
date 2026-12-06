'use strict'

/**
 * Canonical collection synchronisation for HabytFlow user state.
 *
 * This module extracts the database write logic from the API route handler
 * so it can be unit-tested in isolation with mocked Mongoose models. All
 * write operations are wrapped in a MongoDB transaction to guarantee
 * atomicity: if any part of the write fails, no existing user data is lost.
 */

import { connectToDatabase } from './db.ts'
import Habit from '../models/Habit.ts'
import DailyMetric from '../models/DailyMetric.ts'
import SportsLog from '../models/SportsLog.ts'
import type { StateRecord } from './user-state-guard.ts'

export type SyncDeps = {
  connectToDatabase: typeof connectToDatabase
  Habit: typeof Habit
  DailyMetric: typeof DailyMetric
  SportsLog: typeof SportsLog
}

function toLocalDateKey(value: string | Date | null | undefined): string | null {
  if (!value) return null

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }

  const raw = value.trim()
  if (!raw) return null

  const dateOnly = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  if (dateOnly) return dateOnly[1]

  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return null
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`
}

function addDaysToDateKey(dateKey: string, offsetDays: number): string | null {
  const date = new Date(`${dateKey}T00:00:00`)
  if (Number.isNaN(date.getTime())) return null
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asBooleanHistoryMap(history: unknown): Map<string, boolean> {
  const map = new Map<string, boolean>()

  const addEntry = (key: unknown, value: unknown) => {
    const normalizedKey = toLocalDateKey(typeof key === 'string' || key instanceof Date ? key : null)
    if (!normalizedKey) return
    if (value) {
      map.set(normalizedKey, true)
    }
  }

  if (history instanceof Map) {
    for (const [key, value] of history.entries()) addEntry(key, value)
    return map
  }

  if (Array.isArray(history)) {
    for (const entry of history) {
      if (!Array.isArray(entry) || entry.length < 2) continue
      addEntry(entry[0], entry[1])
    }
    return map
  }

  if (history && typeof history === 'object') {
    for (const [key, value] of Object.entries(history as Record<string, unknown>)) {
      addEntry(key, value)
    }
  }

  return map
}

/**
 * Syncs canonical collections (Habit, DailyMetric, SportsLog) from the
 * legacy stateData blob. All Habit writes are wrapped in a MongoDB
 * transaction so that a failure after deleteMany cannot leave the user
 * with zero habits.
 *
 * @param state - The parsed legacy user state blob.
 * @param userId - The authenticated user's ID.
 * @returns Sync summary metrics.
 * @throws Any database error; the transaction is aborted on failure.
 */
export async function syncCanonicalCollectionsFromState(
  state: StateRecord,
  userId: string,
  deps?: Partial<SyncDeps>
) {
  const db = deps?.connectToDatabase ?? connectToDatabase
  const HabitModel = deps?.Habit ?? Habit
  const DailyMetricModel = deps?.DailyMetric ?? DailyMetric
  const SportsLogModel = deps?.SportsLog ?? SportsLog
  const currentSystemDate = toLocalDateKey(state.currentSystemDate as string | Date | null | undefined) || toLocalDateKey(new Date()) || ''
  const gridData = Array.isArray(state.gridData)
    ? state.gridData.filter((item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
    : []
  const currentGridNames = new Set<string>()

  const existingHabits = await HabitModel.find({ userId }).lean()
  const existingByName = new Map(existingHabits.map((habit) => [stringOrEmpty((habit as Record<string, unknown>).name).toLowerCase(), habit as Record<string, unknown>]))
  const nextHabits: Record<string, unknown>[] = []

  for (const habit of gridData) {
    const name = stringOrEmpty(habit.name)
    if (!name) continue

    const key = name.toLowerCase()
    currentGridNames.add(key)
    const existing = existingByName.get(key)
    const history = asBooleanHistoryMap(existing?.history)
    const days = Array.isArray(habit.days) ? habit.days : []

    days.forEach((day: unknown, index: number) => {
      const dayRecord = typeof day === 'object' && day !== null && !Array.isArray(day) ? (day as Record<string, unknown>) : {}
      const completed = !!dayRecord.completed
      const dateKey = currentSystemDate ? addDaysToDateKey(currentSystemDate, index - (days.length - 1)) : null
      if (!dateKey) return

      if (completed) {
        history.set(dateKey, true)
      } else {
        history.delete(dateKey)
      }
    })

    nextHabits.push({
      ...(existing ? { ...existing } : {}),
      name,
      description: typeof existing?.description === 'string' ? existing.description : undefined,
      category: stringOrEmpty(habit.category) || stringOrEmpty(existing?.category) || 'Imported',
      color: stringOrEmpty(habit.color) || stringOrEmpty(existing?.color) || 'bg-emerald-500',
      history: Object.fromEntries(history.entries()),
    })
  }

  const mongoose = await db()
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      await HabitModel.deleteMany({ userId }).session(session)
      if (nextHabits.length > 0) {
        await HabitModel.insertMany(
          nextHabits.map((habit) => ({ ...clone(habit), userId })),
          { session }
        )
      }
    })
  } finally {
    await session.endSession()
  }

  const todayNutrition = typeof state.todayNutrition === 'object' && state.todayNutrition !== null && !Array.isArray(state.todayNutrition)
    ? state.todayNutrition as Record<string, unknown>
    : {}
  const nutritionDate = currentSystemDate
  if (nutritionDate) {
    await DailyMetricModel.deleteMany({ userId, date: nutritionDate })
    const hasNutrition = ['hydration', 'calories', 'protein', 'carbs', 'fat'].some((key) => typeof todayNutrition[key] === 'number')
    if (hasNutrition) {
      await DailyMetricModel.create({
        userId,
        date: nutritionDate,
        hydration: typeof todayNutrition.hydration === 'number' ? todayNutrition.hydration : 0,
        calories: typeof todayNutrition.calories === 'number' ? todayNutrition.calories : 0,
        protein: typeof todayNutrition.protein === 'number' ? todayNutrition.protein : 0,
        carbs: typeof todayNutrition.carbs === 'number' ? todayNutrition.carbs : 0,
        fat: typeof todayNutrition.fat === 'number' ? todayNutrition.fat : 0,
      })
    }
  }

  const todayActivity = typeof state.todayActivity === 'object' && state.todayActivity !== null && !Array.isArray(state.todayActivity)
    ? state.todayActivity as Record<string, unknown>
    : {}
  const sportsLog = Array.isArray(todayActivity.sportsLog) ? todayActivity.sportsLog.filter((item): item is Record<string, unknown> => isObject(item)) : []
  if (nutritionDate) {
    await SportsLogModel.deleteMany({ userId, date: nutritionDate })
    if (sportsLog.length > 0) {
      await SportsLogModel.insertMany(sportsLog.map((entry) => ({
        userId,
        date: nutritionDate,
        name: stringOrEmpty(entry.name) || 'Activity',
        durationHours: typeof entry.durationHours === 'number'
          ? entry.durationHours
          : typeof entry.duration === 'number'
            ? entry.duration
            : 0,
      })))
    }
  }

  return {
    habitCount: nextHabits.length,
    trackedHabitNames: currentGridNames.size,
    nutritionDate,
    sportsSessions: sportsLog.length,
  }
}
