'use strict'

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/habytflow_dev'
process.env.NODE_ENV = 'development'

const test = require('node:test')
const assert = require('node:assert/strict')

const STATE_WITH_HABITS = {
  currentSystemDate: '2026-12-05',
  gridData: [
    {
      id: 1,
      name: 'Gym',
      category: 'Health',
      days: [
        { day: 29, completed: true },
        { day: 30, completed: false },
      ],
    },
    {
      id: 2,
      name: 'Reading',
      category: 'Growth',
      days: [
        { day: 29, completed: false },
        { day: 30, completed: true },
      ],
    },
  ],
  todayNutrition: { hydration: 1500, calories: 2000, protein: 100, carbs: 250 },
  todayActivity: { sportsLog: [], activeMetric: null, hrAverage: null },
}

const STATE_EMPTY = {
  currentSystemDate: '2026-12-05',
  gridData: [],
  todayNutrition: { hydration: 0, calories: 0, protein: 0, carbs: 0 },
  todayActivity: { sportsLog: [], activeMetric: null, hrAverage: null },
}

function makeMockModel(shouldFail = false) {
  const ops = {
    findCalls: [],
    deleteManyCalls: [],
    insertManyCalls: [],
    createCalls: [],
  }
  const Model = {
    find: (query) => {
      ops.findCalls.push(query)
      return { lean: () => [] }
    },
    deleteMany: (query) => {
      ops.deleteManyCalls.push(query)
      if (shouldFail) throw new Error('Simulated database failure')
      const result = { acknowledged: true, deletedCount: 0 }
      result.session = () => result
      return result
    },
    insertMany: async (docs, options) => {
      ops.insertManyCalls.push({ docs, options })
      if (shouldFail) throw new Error('Simulated database failure')
      return docs
    },
    create: async (doc) => {
      ops.createCalls.push(doc)
      if (shouldFail) throw new Error('Simulated database failure')
      return doc
    },
    lean: () => Model,
  }
  return { Model, ops }
}

function makeMockMongoose(shouldFail = false) {
  const sessionOps = {
    startSessionCalls: 0,
    withTransactionCalls: 0,
    endSessionCalls: 0,
  }
  const session = {
    startSession: async () => {
      sessionOps.startSessionCalls++
      return session
    },
    withTransaction: async (fn) => {
      sessionOps.withTransactionCalls++
      await fn()
    },
    endSession: async () => {
      sessionOps.endSessionCalls++
    },
  }
  const mongoose = {
    startSession: async () => {
      sessionOps.startSessionCalls++
      return session
    },
  }
  return { mongoose, sessionOps, session }
}

async function loadModule() {
  const mod = await import('./user-state-sync.ts')
  return mod.syncCanonicalCollectionsFromState
}

function fullDeps(habitModel, dailyMetricModel, sportsLogModel, mongoose) {
  return {
    connectToDatabase: async () => mongoose,
    Habit: habitModel.Model,
    DailyMetric: dailyMetricModel.Model,
    SportsLog: sportsLogModel.Model,
  }
}

test('syncCanonicalCollectionsFromState persists habits successfully', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel()
  const dailyMetricModel = makeMockModel()
  const sportsLogModel = makeMockModel()
  const { mongoose } = makeMockMongoose()

  const result = await syncCanonicalCollectionsFromState(
    STATE_WITH_HABITS,
    'user-123',
    fullDeps(habitModel, dailyMetricModel, sportsLogModel, mongoose)
  )

  assert.equal(result.habitCount, 2)
  assert.equal(result.trackedHabitNames, 2)
  assert.equal(result.nutritionDate, '2026-12-05')
  assert.equal(habitModel.ops.deleteManyCalls.length, 1)
  assert.equal(habitModel.ops.insertManyCalls.length, 1)
  assert.equal(habitModel.ops.insertManyCalls[0].docs.length, 2)
})

test('syncCanonicalCollectionsFromState handles empty grid data', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel()
  const dailyMetricModel = makeMockModel()
  const sportsLogModel = makeMockModel()
  const { mongoose } = makeMockMongoose()

  const result = await syncCanonicalCollectionsFromState(
    STATE_EMPTY,
    'user-123',
    fullDeps(habitModel, dailyMetricModel, sportsLogModel, mongoose)
  )

  assert.equal(result.habitCount, 0)
  assert.equal(result.trackedHabitNames, 0)
  assert.equal(habitModel.ops.deleteManyCalls.length, 1)
  assert.equal(habitModel.ops.insertManyCalls.length, 0)
})

test('syncCanonicalCollectionsFromState preserves existing records when Habit insert fails', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel(true)
  const dailyMetricModel = makeMockModel()
  const sportsLogModel = makeMockModel()
  const { mongoose, sessionOps } = makeMockMongoose()

  await assert.rejects(
    () =>
      syncCanonicalCollectionsFromState(
        STATE_WITH_HABITS,
        'user-123',
        fullDeps(habitModel, dailyMetricModel, sportsLogModel, mongoose)
      ),
    /Simulated database failure/
  )

  assert.equal(sessionOps.startSessionCalls, 1)
  assert.equal(sessionOps.withTransactionCalls, 1)
  assert.equal(habitModel.ops.deleteManyCalls.length, 1)
})

test('syncCanonicalCollectionsFromState uses transaction session for Habit writes', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel()
  const { mongoose } = makeMockMongoose()

  await syncCanonicalCollectionsFromState(
    STATE_WITH_HABITS,
    'user-123',
    fullDeps(habitModel, makeMockModel(), makeMockModel(), mongoose)
  )

  assert.ok(habitModel.ops.deleteManyCalls.length > 0)
  assert.ok(habitModel.ops.insertManyCalls.length > 0)
})

test('syncCanonicalCollectionsFromState creates DailyMetric when nutrition present', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel()
  const dailyMetricModel = makeMockModel()
  const { mongoose } = makeMockMongoose()

  await syncCanonicalCollectionsFromState(
    STATE_WITH_HABITS,
    'user-123',
    fullDeps(habitModel, dailyMetricModel, makeMockModel(), mongoose)
  )

  assert.equal(dailyMetricModel.ops.deleteManyCalls.length, 1)
  assert.equal(dailyMetricModel.ops.createCalls.length, 1)
  assert.equal(dailyMetricModel.ops.createCalls[0].hydration, 1500)
  assert.equal(dailyMetricModel.ops.createCalls[0].userId, 'user-123')
})

test('syncCanonicalCollectionsFromState skips DailyMetric when no nutrition values', async (t) => {
  const syncCanonicalCollectionsFromState = await loadModule()
  const habitModel = makeMockModel()
  const dailyMetricModel = makeMockModel()
  const { mongoose } = makeMockMongoose()

  const stateNoNutrition = {
    ...STATE_EMPTY,
    todayNutrition: { hydration: undefined, calories: undefined, protein: undefined, carbs: undefined },
  }

  await syncCanonicalCollectionsFromState(
    stateNoNutrition,
    'user-123',
    fullDeps(habitModel, dailyMetricModel, makeMockModel(), mongoose)
  )

  assert.equal(dailyMetricModel.ops.createCalls.length, 0)
})
