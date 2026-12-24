import { beforeAll, expect, it } from 'vitest'
import { hours, ok, serviceClient, signIn, type Person } from '../support/client'
import { createPerson } from '../support/seed'

const admin = serviceClient()
let owner: Person, manager: Person, nadia: Person

beforeAll(async () => {
  ;[owner, manager, nadia] = await Promise.all(['olivia', 'marcus', 'nadia'].map(signIn))
})

const access = (who: Person, id: string, change: { p_role?: string; p_is_active?: boolean }) =>
  who.db.rpc('update_employee_access', { p_employee_id: id, ...change })
const profile = (id: string) => ok(admin.from('profiles').select('role, is_active').eq('id', id).single())

it('only an owner can change roles or accounts', async () => {
  for (const who of [manager, nadia]) expect((await access(who, nadia.id, { p_role: 'manager' })).error?.code).toBe('42501')
  for (const who of [owner, manager, nadia]) {
    expect((await who.db.from('profiles').update({ role: 'owner' }).eq('id', nadia.id)).error?.code).toBe('42501')
  }
  expect(await profile(nadia.id)).toEqual({ role: 'employee', is_active: true })
})

it('an owner cannot demote or deactivate themselves', async () => {
  expect((await access(owner, owner.id, { p_role: 'manager' })).error).not.toBeNull()
  expect((await access(owner, owner.id, { p_is_active: false })).error).not.toBeNull()
})

it('deactivating takes effect at once, for a session that is already open', async () => {
  const id = await createPerson('leaver', 'Lee Moss', 'employee')
  const [patient] = await ok(admin.from('patients').insert({ patient_code: 'CC-0901', first_name: 'Hugo', last_name: 'Leaver' }).select('id'))
  await ok(admin.from('patient_assignments').insert({ patient_id: patient.id, employee_id: id }).select())
  await ok(admin.from('tasks').insert({ title: 'Leaver task', patient_id: patient.id, assigned_to: id }).select())
  const leaver = await signIn('leaver')
  const visible = async () => [
    (await ok(leaver.db.from('patients').select('id'))).length,
    (await ok(leaver.db.from('tasks').select('id'))).length,
    (await ok(leaver.db.from('notifications').select('id'))).length,
  ]
  expect(await visible()).toEqual([1, 1, 1])
  await ok(access(owner, id, { p_is_active: false }))
  expect(await visible()).toEqual([0, 0, 0])
  await ok(access(owner, id, { p_is_active: true }))
  expect(await visible()).toEqual([1, 1, 1])
})

it('two owners demoting each other at the same moment still leave one', async () => {
  const [a, b] = [await createPerson('owner-a', 'Ada Pike', 'owner'), await createPerson('owner-b', 'Ben Pike', 'owner')]
  const [pa, pb] = [await signIn('owner-a'), await signIn('owner-b')]
  const results = await Promise.all([access(pa, b, { p_role: 'employee' }), access(pb, a, { p_role: 'employee' })])
  expect(results.filter((r) => r.error === null)).toHaveLength(1)
  expect([(await profile(a)).role, (await profile(b)).role].sort()).toEqual(['employee', 'owner'])
  await ok(admin.from('profiles').update({ role: 'employee', is_active: false }).in('id', [a, b]).select())
})

it('counts the work of each employee', async () => {
  const id = await createPerson('counted', 'Cora Finch', 'employee')
  await ok(admin.from('tasks').insert([
    { title: 'a', assigned_to: id, status: 'pending', due_date: hours(-5) },
    { title: 'b', assigned_to: id, status: 'in_progress', due_date: null },
    { title: 'c', assigned_to: id, status: 'completed', due_date: null },
  ]).select())
  const expected = { employee_id: id, active_patients: 0, pending_tasks: 1, in_progress_tasks: 1, completed_tasks: 1, overdue_tasks: 1, upcoming_appointments: 0 }
  expect(await ok(manager.db.rpc('employee_workloads', { p_employee_ids: [id] }))).toEqual([expected])
  expect(await ok(nadia.db.rpc('employee_workloads', { p_employee_ids: [id] }))).toMatchObject([{ pending_tasks: 0, completed_tasks: 0 }])
})
