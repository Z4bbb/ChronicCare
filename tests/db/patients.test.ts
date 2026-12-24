import { beforeAll, expect, it } from 'vitest'
import { ok, serviceClient, signIn, type Person } from '../support/client'

const admin = serviceClient()
let manager: Person, nadia: Person, theo: Person, dana: Person

beforeAll(async () => {
  ;[manager, nadia, theo, dana] = await Promise.all(['marcus', 'nadia', 'theo', 'dana'].map(signIn))
})

const register = (last: string, extra: Record<string, unknown> = {}) =>
  manager.db.rpc('register_patient', {
    p_first_name: ' Test ', p_last_name: last, p_date_of_birth: '1960-02-29', p_contact_number: '', p_email: null,
    p_enrollment_date: null, p_notes: null, p_condition_ids: [], ...extra,
  })
const logs = async (id: string) =>
  (await ok(admin.from('activity_logs').select('activity_type').eq('patient_id', id))).map((r) => r.activity_type).sort()
const assignments = (id: string) => ok(admin.from('patient_assignments').select('employee_id, status, ended_at').eq('patient_id', id).order('assigned_at'))

it('registers a patient with conditions, a coordinator and log entries', async () => {
  const [condition] = await ok(admin.from('conditions').select('id').limit(1))
  const patient = await ok(register('Complete', { p_condition_ids: [condition.id, condition.id], p_coordinator_id: nadia.id }))
  expect(patient).toMatchObject({ first_name: 'Test', status: 'active', contact_number: null })
  expect(patient.patient_code).toMatch(/^CC-\d{4,}$/)
  expect(await ok(admin.from('patient_conditions').select('id').eq('patient_id', patient.id))).toHaveLength(1)
  expect(await assignments(patient.id)).toEqual([{ employee_id: nadia.id, status: 'active', ended_at: null }])
  expect(await logs(patient.id)).toEqual(['coordinator_assigned', 'patient_registered'])
})

it('leaves nothing behind when registration fails', async () => {
  const inactive = await register('Halfway', { p_coordinator_id: dana.id })
  expect(inactive.error?.message).toMatch(/not an active employee/)
  const badCondition = await register('Halfway', { p_condition_ids: ['00000000-0000-4000-8000-000000000000'] })
  expect(badCondition.error?.code).toBe('23503')
  expect(await ok(admin.from('patients').select('id').eq('last_name', 'Halfway'))).toEqual([])
})

it('requires a name', async () => {
  expect((await register('   ')).error?.message).toBe('Last name is required')
})

it('updates only what changed, and logs only real changes', async () => {
  const { id } = await ok(register('Edited'))
  const update = (p_patch: object, p_condition_ids: string[] | null = null) => manager.db.rpc('update_patient', { p_patient_id: id, p_patch, p_condition_ids })
  expect(await ok(update({ notes: 'Prefers mornings' }))).toMatchObject({ notes: 'Prefers mornings', date_of_birth: '1960-02-29' })
  await ok(update({ notes: ' Prefers mornings ' }))
  expect(await logs(id)).toEqual(['patient_registered', 'patient_updated'])
  expect((await update({ status: 'discharged' })).error?.message).toMatch(/unsupported fields/)
})

it('keeps the history when the coordinator changes', async () => {
  const { id } = await ok(register('Handover', { p_coordinator_id: nadia.id }))
  const change = (p_employee_id: string | null) => manager.db.rpc('reassign_patient_coordinator', { p_patient_id: id, p_employee_id })

  await ok(change(theo.id))
  await ok(change(theo.id)) // the same person again: nothing happens
  await change(null)
  const rows = await assignments(id)
  expect(rows.map((r) => [r.employee_id, r.status])).toEqual([[nadia.id, 'transferred'], [theo.id, 'completed']])
  expect(rows.every((r) => r.ended_at !== null)).toBe(true)
  expect(await logs(id)).toEqual(['coordinator_assigned', 'coordinator_reassigned', 'coordinator_removed', 'patient_registered'])
  expect(await ok(nadia.db.from('patients').select('id').eq('id', id))).toEqual([])
})

it('never ends up with two active coordinators when changes arrive together', async () => {
  const { id } = await ok(register('Race'))
  const results = await Promise.all(
    [nadia, theo, nadia, theo].map((e) => manager.db.rpc('reassign_patient_coordinator', { p_patient_id: id, p_employee_id: e.id }))
  )
  expect(results.map((r) => r.error)).toEqual([null, null, null, null])
  expect((await assignments(id)).filter((r) => r.status === 'active')).toHaveLength(1)
})
