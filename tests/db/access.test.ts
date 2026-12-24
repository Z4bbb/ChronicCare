import { beforeAll, describe, expect, it } from 'vitest'
import { anonClient, hours, ok, serviceClient, signIn, type Person } from '../support/client'
import { PATIENTS } from '../support/seed'

const TABLES = ['patients', 'patient_conditions', 'patient_assignments', 'appointments', 'tasks', 'activity_logs', 'notifications', 'profiles', 'conditions']

let owner: Person, manager: Person, nadia: Person, dana: Person
let theirs: string // a patient of another employee

beforeAll(async () => {
  ;[owner, manager, nadia, dana] = await Promise.all(['olivia', 'marcus', 'nadia', 'dana'].map(signIn))
  theirs = (await ok(serviceClient().from('patients').select('id').eq('last_name', 'Frame').single())).id
})

describe('without signing in', () => {
  it.each(TABLES)('%s cannot be read', async (table) => {
    const { data, error } = await anonClient().from(table).select('*').limit(1)
    expect(error).not.toBeNull()
    expect(data).toBeNull()
  })

  it.each([
    ['register_patient', { p_first_name: 'A', p_last_name: 'B', p_date_of_birth: null, p_contact_number: null, p_email: null, p_enrollment_date: null, p_notes: null, p_condition_ids: [] }],
    ['generate_appointment_reminders', {}],
    ['generate_task_reminders', {}],
    ['employee_workloads', { p_employee_ids: [] }],
  ])('%s cannot be called', async (fn, args) => {
    const { error } = await anonClient().rpc(fn, args)
    expect(error?.code).toBe('42501')
  })
})

describe('what each role sees', () => {
  it.each(['owner', 'manager'])('%s sees every patient', async (who) => {
    const { db } = who === 'owner' ? owner : manager
    const all = await ok(serviceClient().from('patients').select('id'))
    expect(await ok(db.from('patients').select('id'))).toHaveLength(all.length)
  })

  it('an employee sees only assigned patients, by any route', async () => {
    const rows = await ok(nadia.db.from('patients').select('first_name, last_name'))
    expect(rows.map((r) => `${r.first_name} ${r.last_name}`).sort()).toEqual([...PATIENTS.nadia])
    expect(await ok(nadia.db.from('patients').select('id').eq('id', theirs))).toEqual([])
    expect(await ok(nadia.db.from('patient_conditions').select('id').eq('patient_id', theirs))).toEqual([])
    expect(await ok(nadia.db.from('appointments').select('id').eq('patient_id', theirs))).toEqual([])
    expect(await ok(nadia.db.from('tasks').select('id').eq('patient_id', theirs))).toEqual([])
    expect(await ok(nadia.db.from('activity_logs').select('id').eq('patient_id', theirs))).toEqual([])
  })

  it('an employee sees only their own profile', async () => {
    expect(await ok(nadia.db.from('profiles').select('id'))).toEqual([{ id: nadia.id }])
  })
})

describe('a deactivated employee', () => {
  it.each(['patients', 'patient_conditions', 'patient_assignments', 'appointments', 'tasks', 'activity_logs', 'notifications'])(
    'reads nothing from %s, although work is still assigned to them',
    async (table) => {
      expect(await ok(dana.db.from(table).select('id'))).toEqual([])
    }
  )

  it('can still read their own profile, which the sign-in page needs to explain the refusal', async () => {
    expect(await ok(dana.db.from('profiles').select('is_active'))).toEqual([{ is_active: false }])
  })

  it('cannot change a task assigned to them', async () => {
    const [task] = await ok(serviceClient().from('tasks').select('id').eq('assigned_to', dana.id))
    await dana.db.from('tasks').update({ status: 'completed' }).eq('id', task.id)
    expect((await ok(serviceClient().from('tasks').select('status').eq('id', task.id).single())).status).toBe('pending')
  })
})

describe('an employee cannot do management work', () => {
  it('register a patient', async () => {
    const { error } = await nadia.db.rpc('register_patient', { p_first_name: 'A', p_last_name: 'B', p_date_of_birth: null, p_contact_number: null, p_email: null, p_enrollment_date: null, p_notes: null, p_condition_ids: [] })
    expect(error?.message).toMatch(/Only active owners and managers/)
  })

  it('schedule an appointment', async () => {
    const { data: mine } = await nadia.db.from('patients').select('id').limit(1).single()
    const { error } = await nadia.db.rpc('schedule_appointment', { p_patient_id: mine!.id, p_appointment_type: 'Visit', p_appointment_date: hours(48) })
    expect(error?.code).toBe('42501')
  })

  it('change a coordinator', async () => {
    const { error } = await nadia.db.rpc('reassign_patient_coordinator', { p_patient_id: theirs, p_employee_id: nadia.id })
    expect(error?.code).toBe('42501')
  })

  it.each([
    ['patients', { patient_code: 'X-1', first_name: 'A', last_name: 'B' }],
    ['tasks', { title: 'Mine' }],
    ['conditions', { condition_name: 'Invented' }],
  ])('insert into %s directly', async (table, row) => {
    const { error } = await nadia.db.from(table).insert(row as never)
    expect(error?.code).toBe('42501')
  })

  it('give themselves a patient directly', async () => {
    const { error } = await nadia.db.from('patient_assignments').insert({ patient_id: theirs, employee_id: nadia.id })
    expect(error?.code).toBe('42501')
  })

  it('edit or delete even their own patient directly', async () => {
    const admin = serviceClient()
    const { data: mine } = await nadia.db.from('patients').select('id, notes').limit(1).single()
    await nadia.db.from('patients').update({ notes: 'changed' }).eq('id', mine!.id)
    await nadia.db.from('patients').delete().eq('id', mine!.id)
    expect(await ok(admin.from('patients').select('notes').eq('id', mine!.id).single())).toEqual({ notes: mine!.notes })
  })

  it('write an activity entry in someone else\'s name', async () => {
    const { error } = await nadia.db.from('activity_logs').insert({ performed_by: manager.id, activity_type: 'patient_contact' })
    expect(error?.code).toBe('42501')
  })
})
