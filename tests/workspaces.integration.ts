import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { checkReadOnlySocket, exerciseSocket } from '../apps/sync/test/auth-socket.js'
import { connectDatabase, loadHistory, type Database } from '../packages/database/src/index.js'
import { checkInvitations } from '../packages/database/test/sharing.js'
import { expireSession } from '../packages/database/test/sessions.js'
import {
  accountSession,
  boardAccess,
  boardInfo,
  issuedLink,
  resourceId,
  type AccountSession,
} from '../packages/shared/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import {
  accept,
  button,
  checkLiveRoles,
  createProject,
  live,
  note,
  register,
} from './workspace-browser.js'

async function scenario(origin: string, db: Database, restart: () => Promise<void>) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const owner = await register(browser, origin, 'owner')
    const editorLink = await createProject(owner.page)
    const id = resourceId.parse(new URL(owner.page.url()).hash.slice(7))
    const board = '/boards/' + id
    type Client = { session: AccountSession }
    async function request(
      actor: Client,
      path: string,
      method = 'GET',
      body?: unknown,
      expected = 200,
    ) {
      const response = await fetch(origin + '/api' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + actor.session.token,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(8000),
      })
      assert.equal(response.status, expected, method + ' ' + path + ' returned ' + response.status)
      return response
    }
    const role = (actor: Client, target: Client, value: string, status = 204) =>
      request(actor, board + '/members/' + target.session.user.id, 'PATCH', { role: value }, status)
    const issue = async (value: string) =>
      issuedLink.parse(
        await (await request(owner, board + '/links', 'POST', { role: value }, 201)).json(),
      )
    const editor = await register(browser, editorLink, 'editor')
    const commenter = await register(browser, origin, 'commenter')
    const viewer = await register(browser, origin, 'viewer')
    const info = boardInfo.parse(await (await request(owner, board)).json())
    const group = '/workspaces/' + info.workspaceId + '/boards'
    await request(viewer, group, 'GET', undefined, 403)
    await request(owner, board + '/links', 'POST', { role: 'owner' }, 400)
    await role(owner, owner, 'viewer', 409)
    const revoked = await issue('editor')
    await request(owner, board + '/links/' + revoked.id, 'DELETE', undefined, 204)
    await request(viewer, '/invitations/accept', 'POST', { token: revoked.token }, 404)
    await request(viewer, board, 'GET', undefined, 403)
    const sibling = boardInfo.parse(
      await (await request(owner, group, 'POST', { title: 'Private' }, 201)).json(),
    )
    await button(editor.page, 'Accept invitation').click()
    await live(editor.page, 'editor')
    await viewer.page.setViewportSize({ width: 390, height: 844 })
    for (const [person, grant] of [
      [commenter, 'commenter'],
      [viewer, 'viewer'],
    ] as const) {
      const link = await issue(grant)
      await accept(person.page, origin + '/#invite=' + link.token, grant)
      await request(editor, '/invitations/accept', 'POST', { token: link.token }, 404)
      assert.equal(await note(person.page).isEditable(), false)
      await checkReadOnlySocket(origin, id, person.session.token, grant)
    }
    const payload = { type: 'sticky', x: 0, y: 0, w: 180, h: 180, text: 'Forbidden' }
    const deny = async (person: Client) => request(person, board + '/objects', 'POST', payload, 403)
    await deny(viewer)
    await deny(commenter)
    for (const person of [editor, commenter, viewer]) {
      await request(person, board + '/objects')
      await request(person, board + '/access', 'GET', undefined, 403)
      await request(person, board + '/links', 'POST', { role: 'viewer' }, 403)
      await role(person, person, 'owner', 403)
      await request(person, group, 'POST', { title: 'Denied' }, 403)
      await request(person, '/boards/' + sibling.id + '/objects', 'GET', undefined, 403)
      await request(person, '/boards/' + owner.session.board + '/objects', 'GET', undefined, 403)
      const visible = boardInfo.array().parse(await (await request(person, group)).json())
      assert.deepEqual(
        visible.map((item) => item.id),
        [id],
      )
    }
    await exerciseSocket(origin, sibling.id, editor.session.token, 'BOARD_EDIT_DENIED')
    await checkLiveRoles(owner.page, editor.page)
    await role(owner, editor, 'editor')
    const head = async () => (await loadHistory(db, id)).board.head
    const before = await head()
    await checkReadOnlySocket(origin, id, editor.session.token, 'editor', async () => {
      await role(owner, editor, 'viewer')
    })
    await deny(editor)
    assert.equal(await head(), before)
    await restart()
    await note(owner.page).fill('After restart')
    for (const person of [editor, commenter, viewer]) {
      await person.page.waitForFunction(
        () => document.querySelector('textarea')?.value === 'After restart',
      )
    }
    await viewer.page.reload()
    await live(viewer.page, 'viewer')
    await button(viewer.page, 'Boards').click()
    await button(viewer.page, 'Open Retrospective').waitFor()
    assert.equal(await button(viewer.page, 'Open Private').count(), 0)
    assert.equal(
      await viewer.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )
    await checkInvitations(db, sibling.id, owner.session.user.id, viewer.session.user.id)
    await request(viewer, '/auth/logout', 'POST', undefined, 204)
    await viewer.page.reload()
    await button(viewer.page, 'Sign in').waitFor()
    await expireSession(db, commenter.session.token)
    await commenter.page.reload()
    await button(commenter.page, 'Sign in').waitFor()
    const cookie = 'mirro_session=' + owner.session.token
    const restore = await fetch(origin + '/api/auth/restore', {
      method: 'POST',
      headers: { cookie, origin: 'https://invalid.example' },
    })
    assert.equal(restore.status, 403)

    // Transfer the editor's only owned board, then verify login with no owned boards.
    const personal = '/boards/' + editor.session.board
    const transfer = issuedLink.parse(
      await (await request(editor, personal + '/links', 'POST', { role: 'editor' }, 201)).json(),
    )
    await request(editor, '/invitations/accept', 'POST', { token: transfer.token }, 409)
    await request(owner, '/invitations/accept', 'POST', { token: transfer.token })
    await request(
      editor,
      personal + '/members/' + owner.session.user.id,
      'PATCH',
      { role: 'owner' },
      204,
    )
    await request(
      editor,
      personal + '/members/' + editor.session.user.id,
      'PATCH',
      { role: 'viewer' },
      204,
    )
    const login = await request(editor, '/auth/login', 'POST', {
      email: editor.session.user.email,
      password: editor.password,
    })
    assert.equal(accountSession.parse(await login.json()).board, null)
    const access = boardAccess.parse(await (await request(owner, board + '/access')).json())
    assert.equal(access.members.length, 4)
    assert.equal(access.links.length, 0)
  } finally {
    await browser.close()
  }
}

test('four accounts share one board, enforce live roles and restore authorized sessions', () =>
  withStorage(async ({ url }) => {
    const database = url()
    const storage = connectDatabase(database)
    try {
      await withServers(
        database,
        (origin, restart) => scenario(origin, storage.db, restart),
        'accounts',
      )
    } finally {
      await storage.close()
    }
  }))
