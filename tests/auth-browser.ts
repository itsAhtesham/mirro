import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, type Page } from 'playwright'
import type { Database } from '../packages/database/src/index.js'
import { expireSession } from '../packages/database/test/sessions.js'
import { accountSession } from '../packages/shared/src/index.js'

async function signOutWithDraft(page: Page, confirm: boolean) {
  const dialog = page.waitForEvent('dialog')
  const click = page.getByRole('button', { name: 'Sign out' }).click()
  const prompt = await dialog
  if (confirm) await prompt.accept()
  else await prompt.dismiss()
  await click
  assert.match(prompt.message(), /discard.*unsaved/i)
}

async function checkPendingLogout(page: Page, origin: string, token: string) {
  const note = page.getByRole('textbox', { name: 'Sticky note' })
  const sessionStatus = async () =>
    (
      await fetch(origin + '/api/auth/me', {
        headers: { authorization: 'Bearer ' + token },
      })
    ).status
  await page.locator('[data-status="Offline"]').waitFor()
  await note.fill('Local draft')
  await signOutWithDraft(page, false)
  assert.equal(await note.inputValue(), 'Local draft')
  assert.equal(await sessionStatus(), 200)

  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await signOutWithDraft(page, true)
  await page.getByText(/Could not confirm sign-out/).waitFor()
  assert.equal(await note.inputValue(), 'Local draft')
  assert.equal(await note.isEditable(), true)
  assert.match(await page.locator('output').innerText(), /1 pending/)
  assert.equal(await sessionStatus(), 200)

  await signOutWithDraft(page, true)
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await sessionStatus(), 401)
}

export async function checkBrowser(
  origin: string,
  db: Database,
  stopSync: () => Promise<void>,
  restart: () => Promise<void>,
) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(10000)
    const password = randomUUID()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const note = page.getByRole('textbox', { name: 'Sticky note' })
    const add = page.getByRole('button', { name: 'Sticky note' })
    const credentials = async () => {
      await page.getByLabel('Email').fill('person@example.com')
      await page.getByLabel('Password').fill(password)
    }
    async function login() {
      await credentials()
      const response = page.waitForResponse('**/api/auth/login')
      await button('Sign in').click()
      const session = accountSession.parse(await (await response).json())
      await button('Open Idea board').click()
      await page.locator('[data-status="Live"]').waitFor()
      assert.equal(await note.inputValue(), 'Private board')
      return session.token
    }
    async function checkExpired() {
      await page.locator('[data-status="Expired"]').waitFor()
      assert.equal(await note.isEditable(), false)
      assert.equal(await add.count(), 0)
      await button('Sign out').click()
      await button('Sign in').waitFor()
    }

    await page.goto(origin + '/?role=owner')
    await button('Create account').click()
    await page.getByLabel('Display name').fill('Riya')
    await credentials()
    await button('Create account').click()
    await button('Open Idea board').click()
    await add.click()
    await note.fill('Private board')
    await page.locator('[data-status="Live"]').waitFor()
    await button('Sign out').click()
    await button('Sign in').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })

    const firstLogin = await login()
    await page.route('**/objects', (route) => route.fulfill({ status: 403 }), { times: 1 })
    await add.click()
    await page.getByText('The server declined this note.').waitFor()
    assert.equal(await note.isEditable(), true)

    // Expire after join so the next HTTP request discovers it before the socket timer.
    await expireSession(db, firstLogin)
    const creation = page.waitForResponse('**/objects')
    await add.click()
    assert.equal((await creation).status(), 401)
    await checkExpired()

    // Shorten the database lifetime before join to exercise the real socket timer.
    await page.route(
      '**/api/auth/login',
      async (route) => {
        const response = await route.fetch()
        const session = accountSession.parse(await response.json())
        await expireSession(db, session.token, new Date(Date.now() + 3000))
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    await login()
    await checkExpired()

    const token = await login()
    await stopSync()
    await checkPendingLogout(page, origin, token)
    await restart()
    await login()
    await button('Sign out').click()
    await button('Sign in').waitFor()
  } finally {
    await browser.close()
  }
}
