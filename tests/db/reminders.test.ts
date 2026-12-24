import { beforeAll, expect, it } from 'vitest'
import { hours, ok, serviceClient, signIn, type Person } from '../support/client'
import { runWorkflowRequest } from '../support/n8n'

const admin = serviceClient()
let nadia: Person, theo: Person, dana: Person, owner: Person
let patient: string

beforeAll(async () => {
  ;[nadia, theo, dana, owner] = await Promise.all(['nadia', 'theo', 'dana', 'olivia'].map(signIn))
  patient = (await ok(admin.from('patients').select('id').eq('last_name', 'Marsh').single())).id
})

const appointment = async (at: string, extra: Record<string, unknown> = {}) =>
  (await ok(admin.from('appointments').insert({ patient_id: patient, assigned_employee_id: nadia.id, appointment_type: 'Reminder test', appointment_date: at, ...extra }).select('id').single())).id as string
const task = async (at: string, extra: Record<string, unknown> = {}) =>
  (await ok(admin.from('tasks').insert({ title: 'Reminder test', patient_id: patient, assigned_to: nadia.id, due_date: at, ...extra }).select('id').single())).id as string
const types = async (who: Person, id: string) =>
  (await ok(who.db.from('notifications').select('type').eq('entity_id', id))).map((n) => n.type).filter((t) => !t.endsWith('_assigned'))
const run = async () => {
  await ok(admin.rpc('generate_appointment_reminders'))
  await ok(admin.rpc('generate_task_reminders'))
}

it('are created once, however often the job runs, even at the same moment', async () => {
  const [a, soon, late] = [await appointment(hours(23)), await task(hours(23)), await task(hours(-1))]
  await Promise.all([run(), run(), run()])
  expect(await types(nadia, a)).toEqual(['appointment_reminder'])
  expect(await types(nadia, soon)).toEqual(['task_due_soon'])
  expect(await types(nadia, late)).toEqual(['task_overdue'])
  expect(await ok(admin.rpc('generate_appointment_reminders'))).toBe(0)
  expect(await ok(admin.rpc('generate_task_reminders'))).toEqual({ due_soon: 0, overdue: 0 })
})

it('skip work that is closed, too early, too late or not assigned to an active employee', async () => {
  const skipped = [
    await appointment(hours(23), { status: 'cancelled' }),
    await appointment(hours(21.5)),
    await appointment(hours(24.5)),
    await task(hours(23), { status: 'completed' }),
    await task(hours(-25)),
  ]
  const danas = await appointment(hours(23), { assigned_employee_id: dana.id })
  await appointment(hours(23), { assigned_employee_id: null })
  expect(await ok(admin.rpc('generate_appointment_reminders'))).toBe(0)
  await run()
  for (const id of skipped) expect(await types(nadia, id)).toEqual([])
  expect(await types(dana, danas)).toEqual([])
})

it('start again after a new time or a new assignee', async () => {
  const id = await task(hours(23))
  await run()
  await ok(owner.db.from('tasks').update({ assigned_to: theo.id }).eq('id', id).select())
  await run()
  expect([await types(nadia, id), await types(theo, id)]).toEqual([['task_due_soon'], ['task_due_soon']])
  await ok(owner.db.from('tasks').update({ due_date: hours(22.5) }).eq('id', id).select())
  await run()
  expect(await types(theo, id)).toEqual(['task_due_soon', 'task_due_soon'])
})

it('cannot be triggered by a signed-in user, even the owner', async () => {
  for (const fn of ['generate_appointment_reminders', 'generate_task_reminders']) expect((await owner.db.rpc(fn)).error?.code).toBe('42501')
})

it('are created by the requests in the n8n workflow', async () => {
  const [a, t] = [await appointment(hours(23.5)), await task(hours(23.5))]
  const results = await runWorkflowRequest('reminders.json')
  expect(results.map((r) => r.status)).toEqual([200, 200])
  expect([await types(nadia, a), await types(nadia, t)]).toEqual([['appointment_reminder'], ['task_due_soon']])
})

it('can be marked as read by the recipient, and nothing else', async () => {
  const mine = (await ok(nadia.db.from('notifications').select('id').is('read_at', null).limit(1)))[0]
  await ok(nadia.db.from('notifications').update({ read_at: hours(0) }).eq('id', mine.id).select())
  expect((await nadia.db.from('notifications').update({ title: 'Changed' }).eq('id', mine.id)).error?.code).toBe('42501')
  expect((await nadia.db.from('notifications').delete().eq('id', mine.id)).error?.code).toBe('42501')
  expect((await nadia.db.from('notifications').insert({ recipient_id: theo.id, type: 'task_assigned', title: 'Fake' })).error?.code).toBe('42501')
  expect(await ok(theo.db.from('notifications').select('id').eq('id', mine.id))).toEqual([])
  expect(await ok(owner.db.from('notifications').select('id').eq('id', mine.id))).toEqual([])
})
