import { NextRequest, NextResponse } from 'next/server'
export const dynamic = 'force-dynamic'
import { connectToDatabase } from '@/lib/db'
import UserState from '@/models/UserState'
import { isAdminUser } from '@/lib/admin'
import { auth } from '@/lib/auth'
import { dualWriteHabitSchedules } from '@/lib/dual-write-schedule'
import {
  isUnsafeOverwrite,
  type StateRecord,
} from '@/lib/user-state-guard'
import { syncCanonicalCollectionsFromState } from '@/lib/user-state-sync'

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session || !session.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectToDatabase()

    const targetUserId = req.nextUrl.searchParams.get('adminTargetUser')
    const isAdminRequest = Boolean(targetUserId && isAdminUser(session.user))
    const userState = await UserState.findOne({ userId: isAdminRequest ? targetUserId : session.user.id })
    
    if (!userState) {
      return NextResponse.json({ stateData: null, timezone: null })
    }
    
    let parsedState: StateRecord | null = null
    const stateDataValue = userState.stateData
    try {
      parsedState = JSON.parse(userState.stateData)
    } catch {
      return NextResponse.json({ error: 'Stored user state is invalid JSON' }, { status: 500 })
    }

    return NextResponse.json({
      stateData: stateDataValue,
      parsedState,
      timezone: userState.timezone || 'Asia/Kolkata',
      createdAt: userState.createdAt,
      updatedAt: userState.updatedAt,
    })
  } catch (error) {
    console.error('Error fetching user state:', error)
    return NextResponse.json({ error: 'Failed to fetch user state' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session || !session.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { stateData, timezone, allowReset = false } = await req.json()

    if (!stateData) {
      return NextResponse.json({ error: 'stateData is required' }, { status: 400 })
    }

    let incomingState = null
    try {
      incomingState = JSON.parse(stateData)
    } catch {
      return NextResponse.json({ error: 'stateData must be valid JSON' }, { status: 400 })
    }

    await connectToDatabase()

    const existingStateDoc = await UserState.findOne({ userId: session.user.id })
    if (existingStateDoc?.stateData && !allowReset) {
      let existingState = null
      try {
        existingState = JSON.parse(existingStateDoc.stateData)
      } catch {
        existingState = null
      }

      if (isUnsafeOverwrite(existingState, incomingState)) {
        return NextResponse.json(
          { error: 'Refusing to overwrite existing tracked state with empty or preview state' },
          { status: 409 }
        )
      }
    }
    
    const updateFields: { stateData: string; timezone?: string } = { stateData }
    if (timezone) {
      updateFields.timezone = timezone
    }

    // Upsert the user state
    await UserState.findOneAndUpdate(
      { userId: session.user.id },
      { $set: updateFields },
      { upsert: true, returnDocument: 'after' }
    )

    await syncCanonicalCollectionsFromState(incomingState as StateRecord, session.user.id)

    // Phase 1 (Strangler Fig migration): shadow dual-write into the
    // normalized HabitSchedule collection. Non-blocking to correctness —
    // wrapped internally so it can never fail this request or corrupt
    // the legacy stateData save above, which remains authoritative.
    await dualWriteHabitSchedules(
      session.user.id,
      stateData,
      updateFields.timezone || 'Asia/Kolkata'
    )

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error saving user state:', error)
    return NextResponse.json({ error: 'Failed to save user state' }, { status: 500 })
  }
}
