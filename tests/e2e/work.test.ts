import { hours, ok, serviceClient } from '../support/client'
import { createPerson } from '../support/seed'
import { expect, signInAs, signOut, submitLogin, test, tomorrow } from './app'

const unique = () => Date.now().toString(36)

test('a manager registers a patient, schedules a visit and creates a task; the employee sees and completes it', async ({ page }) => {
  const last = `Flow${unique()}`
  await signInAs(page, 'marcus')

  await page.goto('/patients/new')
  await page.getByRole('button', { name: 'Register patient' }).click()
  await expect(page.getByText('First name is required.')).toBeVisible()
  await page.getByLabel('First name').fill('Greta')
  await page.getByLabel('Last name').fill(last)
  await page.getByLabel('Care coordinator').selectOption({ label: 'Theo Lang' })
  await page.getByRole('button', { name: 'Register patient' }).click()
  await expect(page.getByRole('heading', { name: `Greta ${last}` })).toBeVisible()

  await page.getByRole('button', { name: 'Schedule appointment' }).click()
  const visit = page.getByRole('dialog')
  await visit.getByLabel('Appointment type').fill('Home visit')
  await visit.getByLabel('Date').fill(tomorrow())
  await visit.getByLabel('Time').fill('09:30')
  await visit.getByRole('button', { name: 'Schedule appointment' }).click()
  await expect(visit).toBeHidden()
  await expect(page.locator('main')).toContainText('Home visit')
  await expect(page.locator('main')).toContainText('9:30 AM') // Manila time, although the browser is in New York

  await page.goto('/tasks')
  await page.getByRole('button', { name: 'Create task' }).click()
  const task = page.getByRole('dialog')
  await task.getByLabel('Title').fill(`Call ${last}`)
  await task.getByLabel('Assigned employee').selectOption({ label: 'Theo Lang' })
  await task.getByLabel('Priority').selectOption('high')
  await task.getByRole('button', { name: 'Create task' }).click()
  await expect(task).toBeHidden()

  await signOut(page)
  await signInAs(page, 'theo')
  await page.getByRole('button', { name: /^Notifications, \d+ unread$/ }).click()
  await page.getByRole('dialog').getByText('Task assigned to you').first().click()
  const detail = page.getByRole('dialog')
  await expect(detail).toContainText(`Call ${last}`)
  await expect(detail.getByRole('button', { name: 'Cancel task' })).toHaveCount(0)
  await detail.getByRole('button', { name: 'Mark completed' }).click()
  await expect(page.getByText('Task marked as completed.').first()).toBeVisible()
  const saved = await ok(serviceClient().from('tasks').select('status, completed_at').eq('title', `Call ${last}`).single())
  expect(saved.status).toBe('completed')
  expect(saved.completed_at).not.toBeNull()
})

test('an employee marks an overdue appointment as missed', async ({ page }) => {
  const db = serviceClient()
  const nadia = await ok(db.from('profiles').select('id').eq('full_name', 'Nadia Cole').single())
  const patient = await ok(db.from('patients').select('id').eq('last_name', 'Quill').single())
  const visit = await ok(db.from('appointments').insert({ patient_id: patient.id, assigned_employee_id: nadia.id, appointment_type: 'Forgotten visit', appointment_date: hours(-3) }).select('id').single())
  await signInAs(page, 'nadia')
  page.on('dialog', (d) => void d.accept())
  await page.goto(`/appointments?open=${visit.id}`)
  await page.getByRole('dialog').getByRole('button', { name: /missed/i }).click()
  await expect.poll(async () => (await ok(db.from('appointments').select('status').eq('id', visit.id).single())).status).toBe('missed')
})

test('the overview count and the list it opens agree', async ({ page }) => {
  await ok(serviceClient().from('tasks').insert({ title: 'Overdue on purpose', due_date: hours(-30) }).select())
  await signInAs(page, 'olivia')
  const card = page.getByRole('link', { name: /Overdue tasks/ })
  const count = Number((await card.innerText()).match(/^\d+$/m)![0])
  expect(count).toBeGreaterThan(0)
  await card.click()
  await expect(page).toHaveURL(/due=overdue/)
  await expect(page.locator('main')).toContainText(new RegExp(`of ${count}\\b`))
})

test('searching and filtering patients', async ({ page }) => {
  await signInAs(page, 'marcus')
  await page.goto('/patients')
  await page.getByPlaceholder('Search name or patient code').fill('vance bea')
  await expect(page.getByRole('link', { name: 'Arthur Quill' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Beatrice Vance' })).toBeVisible()
  await page.goto('/patients?coordinator=none')
  await expect(page.getByRole('link', { name: 'Gordon Ames' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beatrice Vance' })).toHaveCount(0)
})

test('an owner deactivates an account, and that person can no longer sign in; a manager has no such controls', async ({ page }) => {
  const key = `temp${unique()}`
  await createPerson(key, `Temp ${key}`, 'employee')

  await signInAs(page, 'marcus')
  await page.goto(`/employees`)
  await page.getByRole('button', { name: `View Temp ${key}` }).click()
  await expect(page.getByRole('dialog')).toContainText(`Temp ${key}`)
  await expect(page.getByRole('button', { name: 'Deactivate account…' })).toHaveCount(0)

  await page.goto('/')
  await signOut(page)
  await signInAs(page, 'olivia')
  await page.goto('/employees')
  await page.getByRole('button', { name: `View Temp ${key}` }).click()
  await page.getByRole('button', { name: 'Deactivate account…' }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('button', { name: 'Reactivate account…' })).toBeVisible()

  await page.goto('/')
  await signOut(page)
  await submitLogin(page, key)
  await expect(page.getByRole('alert')).toContainText('inactive')
})

test('reports show figures for the chosen period', async ({ page }) => {
  await signInAs(page, 'olivia')
  await page.goto('/reports?range=7d')
  for (const title of ['Appointments', 'Tasks created', 'Tasks completed', 'Patient enrollment']) await expect(page.locator('main').getByText(title, { exact: true }).first()).toBeVisible()
  await expect(page.locator('main')).toContainText(/\d+ ?\n?patients enrolled/)
  await expect(page.locator('main [role=alert]')).toHaveCount(0)
})
