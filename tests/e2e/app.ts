import { expect, test as base, type Page } from '@playwright/test'
import { PASSWORD, mail } from '../support/client'

/** Fails a test on any script error, or any request that leaves this computer. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    const problems: string[] = []
    page.on('pageerror', (e) => problems.push(`script error: ${e.message}`))
    page.on('request', (r) => {
      const { protocol, hostname } = new URL(r.url())
      if (protocol.startsWith('http') && hostname !== '127.0.0.1') problems.push(`request to ${hostname}`)
    })
    await provide(page)
    expect(problems).toEqual([])
  },
})
export { expect }

export async function submitLogin(page: Page, name: string, password = PASSWORD) {
  await page.getByLabel('Email').fill(mail(name))
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

export async function signInAs(page: Page, name: string) {
  await page.goto('/login')
  await submitLogin(page, name)
  // Not the Overview heading: after a sign-out, the app opens the page that was left.
  await expect(page.getByRole('button', { name: 'Sign out' }).first()).toBeVisible()
}

/** Tomorrow in Manila, as the date inputs expect it. */
export const tomorrow = () => new Date(Date.now() + 32 * 3_600_000).toISOString().slice(0, 10)

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(page).toHaveURL(/\/login$/)
}
