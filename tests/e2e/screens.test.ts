import { expect, signInAs, submitLogin, test } from './app'

const SCREENS = [
  ['Overview', '/'],
  ['Patients', '/patients'],
  ['Appointments', '/appointments'],
  ['Tasks', '/tasks'],
  ['Employees', '/employees'],
  ['Reports', '/reports'],
  ['Settings', '/settings'],
]
const MANAGEMENT = ['Employees', 'Reports']

for (const who of ['olivia', 'marcus', 'nadia']) {
  test(`${who} can open every screen their role allows`, async ({ page }) => {
    await signInAs(page, who)
    for (const [name, path] of SCREENS) {
      await page.goto(path)
      const allowed = who !== 'nadia' || !MANAGEMENT.includes(name)
      await expect(page.getByRole('heading', { name: allowed ? name : 'Access restricted', level: 1 })).toBeVisible()
      await expect(page.locator('main [role=alert]')).toHaveCount(0)
      await expect(page.locator('main [role=status][aria-label^=Loading]')).toHaveCount(0) // finished loading
      await expect(page.getByRole('link', { name: 'Employees' })).toHaveCount(who === 'nadia' ? 0 : 1)
    }
  })
}

test('an employee cannot open patient registration or another employee\'s patient', async ({ page, browser }) => {
  const other = await browser.newPage()
  await signInAs(other, 'marcus')
  await other.goto('/patients')
  await other.getByRole('link', { name: 'Delia Frame' }).click()
  await expect(other.getByRole('heading', { name: 'Delia Frame' })).toBeVisible()
  const address = new URL(other.url()).pathname
  await other.close()

  await signInAs(page, 'nadia')
  await page.goto('/patients/new')
  await expect(page.getByText("You don't have permission to view this page.")).toBeVisible()
  await page.goto('/patients')
  await expect(page.getByRole('link', { name: 'Arthur Quill' })).toBeVisible()
  await expect(page.getByText('Delia Frame')).toHaveCount(0)
  await page.goto(address)
  await expect(page.locator('main')).toContainText(/not found|access/i)
  await expect(page.getByText('Delia Frame')).toHaveCount(0)
})

test('signing in: page protected, wrong password, inactive account, then back to the requested page', async ({ page }) => {
  await page.goto('/tasks')
  await expect(page).toHaveURL(/\/login$/)
  await submitLogin(page, 'nadia', 'wrong-password')
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.')
  await submitLogin(page, 'dana')
  await expect(page.getByRole('alert')).toHaveText('Your account is inactive. Contact your administrator.')
  await submitLogin(page, 'nadia')
  await expect(page).toHaveURL(/\/tasks$/)
  await page.goto('/settings')
  await page.locator('main').getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test('a failing request shows an error, and the page recovers', async ({ page }) => {
  await signInAs(page, 'marcus')
  await page.route('**/rest/v1/patients*', (r) => r.fulfill({ status: 500, json: { message: 'Database unavailable' } }))
  await page.goto('/patients')
  await expect(page.locator('main [role=alert]')).toBeVisible()
  await page.unroute('**/rest/v1/patients*')
  await page.reload()
  await expect(page.getByRole('link', { name: 'Arthur Quill' })).toBeVisible()
})

test('the dark theme is remembered', async ({ page }) => {
  await signInAs(page, 'nadia')
  await page.goto('/settings')
  await page.getByText('Dark', { exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})
