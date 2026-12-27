import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { type Browser, type Page } from 'playwright'
import { accountSession } from '../packages/shared/src/index.js'

export const button = (page: Page, name: string) => page.getByRole('button', { name })
export const note = (page: Page) => page.getByRole('textbox', { name: 'Sticky note' })
export async function live(page: Page, role: string) {
  await page.locator('[data-status="Live"]').waitFor()
  await page.locator('.board-role').filter({ hasText: role }).waitFor()
}
export async function register(browser: Browser, origin: string, name: string) {
  const page = await browser.newPage()
  page.setDefaultTimeout(9000)
  const email = name + '@example.com'
  const password = randomUUID()
  await page.goto(origin)
  await button(page, 'Create account').click()
  await page.getByLabel('Display name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  const response = page.waitForResponse('**/api/auth/register')
  await button(page, 'Create account').click()
  const session = accountSession.parse(await (await response).json())
  return { page, session, password }
}

export async function createProject(owner: Page) {
  await button(owner, 'New workspace').click()
  await owner.getByLabel('Workspace name').fill('Design team')
  await button(owner, 'Create workspace').click()
  await button(owner, 'New board').click()
  await owner.getByLabel('Board title').fill('Retrospective')
  await button(owner, 'Create board').click()
  await live(owner, 'owner')
  await button(owner, 'Sticky note').click()
  // Sample the header before the server acknowledges the first keystroke.
  const header = await owner.locator('.board-bar').evaluateHandle((bar) => {
    const status = bar.querySelector('output')
    if (!status) throw new Error('Missing board status')
    const controls = Array.from(bar.querySelectorAll('button'))
    let firstSave: string | null = null
    const observer = new MutationObserver(() => {
      if (status.dataset.status === 'Saving') firstSave ??= status.textContent
    })
    observer.observe(status, { attributes: true, attributeFilter: ['data-status'] })
    return () => {
      observer.disconnect()
      return { firstSave, mounted: controls.every((button) => button.isConnected) }
    }
  })
  await note(owner).pressSequentially('Start')
  await live(owner, 'owner')
  assert.deepEqual(await header.evaluate((read) => read()), { firstSave: 'Live', mounted: true })
  assert.ok(await note(owner).evaluate((input) => document.activeElement === input))
  await header.dispose()
  await button(owner, 'Boards').click()
  await button(owner, 'Open Retrospective').click()
  await live(owner, 'owner')
  await owner.reload()
  await live(owner, 'owner')
  assert.equal(await note(owner).inputValue(), 'Start')
  await button(owner, 'Share').click()
  await owner.getByLabel('Invitation role').selectOption('editor')
  await button(owner, 'Create link').click()
  const link = await owner.getByLabel('Invitation link').inputValue()
  await button(owner, 'Close').click()
  return link
}

export async function accept(page: Page, link: string, role: string) {
  await page.goto(link)
  await button(page, 'Accept invitation').click()
  await live(page, role)
}

export async function checkLiveRoles(owner: Page, editor: Page) {
  let disconnected = false
  editor.on('websocket', (ws) => {
    if (ws.url().includes('/sync/')) disconnected = true
  })
  await note(editor).fill('Working together')
  await owner.waitForFunction(
    () => document.querySelector('textarea')?.value === 'Working together',
  )
  await button(owner, 'Share').click()
  const select = owner.getByLabel('Role for editor@example.com')
  await select.selectOption('viewer')
  await live(editor, 'viewer')
  assert.equal(await note(editor).isEditable(), false)
  assert.equal(await button(editor, 'Sticky note').count(), 0)
  await button(owner, 'Close').click()
  await note(owner).fill('Still live')
  await editor.waitForFunction(() => document.querySelector('textarea')?.value === 'Still live')
  assert.equal(disconnected, false)
  await button(owner, 'Share').click()
  await select.selectOption('editor')
  await live(editor, 'editor')
  await editor.context().setOffline(true)
  await editor.locator('[data-status="Offline"]').waitFor()
  await note(editor).fill('Unsent draft')
  await select.selectOption('viewer')
  await owner.waitForFunction(
    () =>
      document.querySelector<HTMLSelectElement>('select[aria-label^="Role for editor"]')?.value ===
      'viewer',
  )
  await editor.context().setOffline(false)
  await live(editor, 'viewer')
  await editor.getByText('Unsaved draft', { exact: false }).click()
  assert.equal(await editor.getByLabel('Unsaved draft').inputValue(), 'Unsent draft')
  assert.equal(await note(editor).inputValue(), 'Still live')
  assert.equal(await note(owner).inputValue(), 'Still live')
  await button(owner, 'Close').click()
}
