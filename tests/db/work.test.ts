import { beforeAll, describe, expect, it } from 'vitest'
import { hours, ok, serviceClient, signIn, type Person } from '../support/client'

const admin = serviceClient()
let manager: Person, nadia: Person, theo: Person
let patient: string

beforeAll(async () => {
  ;[manager, nadia, theo] = await Promise.all(['marcus', 'nadia', 'theo'].map(signIn))
  patient = (await ok(admin.from('patients').select('id').eq('last_name', 'Quill').single())).id
})

/** service_role may not read notifications, so each recipient reads their own. */
async function notificationsFor(entity: string) {
  const read = (p: Person) => ok(p.db.from('notifications').select('recipient_id, type, title, body').eq('entity_id', entity))
  return [...(await read(nadia)), ...(await read(theo))]
}
const logged = async (word: string) =>
  (await ok(admin.from('activity_logs').select('activity_type, created_at').like('description', `%${word}%`).order('created_at'))).map((r) => r.activity_type)

describe('appointments', () => {
  const schedule = (type: string, extra: Record<string, unknown> = {}) =>
    manager.db.rpc('schedule_appointment', { p_patient_id: patient, p_appointment_type: type, p_appointment_date: hours(50), p_employee_id: nadia.id, p_notes: null, ...extra })
  const update = (who: Person, id: string, p_patch: object) => who.db.rpc('update_appointment', { p_appointment_id: id, p_patch })
  /** An appointment whose time has already passed cannot be scheduled, so it is inserted. */
  const past = async (type: string) =>
    (await ok(admin.from('appointments').insert({ patient_id: patient, assigned_employee_id: nadia.id, appointment_type: type, appointment_date: hours(-2) }).select('id').single())).id as string

  it('are refused in the past, without a type, or for a patient who is not active', async () => {
    expect((await schedule('Late', { p_appointment_date: hours(-1) })).error?.message).toMatch(/in the future/)
    expect((await schedule('  ')).error?.message).toMatch(/type is required/)
    const gone = await ok(admin.from('patients').insert({ patient_code: 'CC-0900', first_name: 'Former', last_name: 'Patient', status: 'discharged' }).select('id').single())
    expect((await schedule('Visit', { p_patient_id: gone.id })).error?.message).toMatch(/active patients/)
  })

  it('are logged once per change, with the right entry', async () => {
    const { id } = await ok(schedule('Checkup-L'))
    await ok(update(manager, id, { appointment_date: hours(60) }))
    await ok(update(manager, id, { notes: 'Bring readings' }))
    await ok(update(manager, id, { notes: 'Bring readings' })) // no change
    await ok(update(manager, id, { status: 'cancelled' }))
    await ok(update(manager, id, { status: 'scheduled' }))
    expect(await logged('Checkup-L')).toEqual(['appointment_scheduled', 'appointment_rescheduled', 'appointment_updated', 'appointment_cancelled', 'appointment_reopened'])
  })

  it('can be completed, or missed once their time has passed, by the assigned employee', async () => {
    const id = await past('Checkup-M')
    expect(await ok(update(nadia, id, { status: 'missed', notes: 'No answer' }))).toMatchObject({ status: 'missed', notes: 'No answer' })
    expect((await update(nadia, id, { status: 'completed' })).error?.message).toMatch(/no longer scheduled/)
    expect(await logged('Checkup-M')).toEqual(['appointment_missed'])
  })

  it.each([
    ['cancel', { status: 'cancelled' }],
    ['mark a future one missed', { status: 'missed' }],
    ['move', { appointment_date: hours(80) }],
    ['hand over', { assigned_employee_id: null }],
  ])('employees cannot %s, through the function or directly', async (_, change) => {
    const { id } = await ok(schedule('Checkup-E'))
    expect((await update(nadia, id, change)).error).not.toBeNull()
    expect((await nadia.db.from('appointments').update(change).eq('id', id).select()).error).not.toBeNull()
    expect(await ok(admin.from('appointments').select('status, assigned_employee_id').eq('id', id).single())).toEqual({ status: 'scheduled', assigned_employee_id: nadia.id })
  })

  it('cannot be updated by another employee', async () => {
    const { id } = await ok(schedule('Checkup-O'))
    expect((await update(theo, id, { status: 'completed' })).error?.code).toBe('P0002')
  })

  it('notify the assigned employee, then only the new one after a handover', async () => {
    const { id } = await ok(schedule('Private-type', { p_notes: 'Private note' }))
    expect(await notificationsFor(id)).toMatchObject([{ recipient_id: nadia.id, type: 'appointment_assigned' }])
    await ok(update(manager, id, { assigned_employee_id: theo.id }))
    const all = await notificationsFor(id)
    expect(all.map((n) => n.recipient_id).sort()).toEqual([nadia.id, theo.id].sort())
    expect(JSON.stringify(all)).not.toMatch(/Private|Arthur|Quill|CC-0/)
  })
})

describe('tasks', () => {
  const create = (title: string, extra: Record<string, unknown> = {}) =>
    ok(manager.db.from('tasks').insert({ title, patient_id: patient, assigned_to: nadia.id, created_by: manager.id, due_date: hours(30), ...extra }).select('id').single())
  const set = (who: Person, id: string, change: object) => who.db.from('tasks').update(change).eq('id', id).select('status, completed_at').single()

  it('record when they were completed, and forget it when reopened', async () => {
    const { id } = await create('Task-C')
    expect((await ok(set(nadia, id, { status: 'completed' }))).completed_at).not.toBeNull()
    await ok(set(nadia, id, { status: 'completed' })) // again: no second entry
    expect(await logged('Task-C')).toEqual(['task_completed'])
    expect(await ok(set(nadia, id, { status: 'pending' }))).toEqual({ status: 'pending', completed_at: null })
  })

  it.each([['title', 'Other'], ['priority', 'urgent'], ['due_date', hours(99)], ['assigned_to', null]])('employees cannot change the %s', async (column, value) => {
    const { id } = await create('Task-E')
    expect((await set(nadia, id, { [column]: value })).error?.message).toMatch(/management-controlled/)
  })

  it('cannot be changed by another employee', async () => {
    const { id } = await create('Task-O')
    expect((await set(theo, id, { status: 'completed' })).data).toBeNull()
    expect((await ok(admin.from('tasks').select('status').eq('id', id).single())).status).toBe('pending')
  })

  it('notify the assignee without revealing the task', async () => {
    const { id } = await create('Secret title', { description: 'Secret text', priority: 'urgent' })
    const all = await notificationsFor(id)
    expect(all).toMatchObject([{ recipient_id: nadia.id, type: 'task_assigned' }])
    expect(JSON.stringify(all)).not.toMatch(/Secret|Arthur|Quill|CC-0/)
  })
})
