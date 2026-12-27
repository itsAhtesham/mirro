import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { connectDatabase, type Database } from '../packages/database/src/index.js'
import {
  resourceId,
  discussion,
  commentReceipt,
  inboxItem,
  issuedLink,
} from '../packages/shared/src/index.js'
import { boardObject, versionSummary } from '../packages/crdt/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { button, createProject, live, note, register } from './workspace-browser.js'

async function scenario(origin: string, db: Database, restart: () => Promise<void>) {
  const browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome' })
  try {
    const owner = await register(browser, origin, 'owner')
    await createProject(owner.page)
    const boardId = resourceId.parse(new URL(owner.page.url()).hash.slice(7))
    const board = '/boards/' + boardId
    const threads = board + '/threads'
    async function request(
      client: typeof owner,
      path: string,
      status = 200,
      input?: unknown,
      method = input ? 'POST' : 'GET',
    ) {
      const response = await fetch(origin + '/api' + path, {
        method,
        headers: {
          authorization: 'Bearer ' + client.session.token,
          ...(input ? { 'content-type': 'application/json' } : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
      })
      assert.equal(response.status, status, method + ' ' + path)
      if (status === 204) return
      const result: unknown = await response.json()
      return result
    }
    async function invite(role: string) {
      const link = issuedLink.parse(await request(owner, board + '/links', 201, { role }))
      const client = await register(browser, origin + '/#invite=' + link.token, role)
      await button(client.page, 'Accept invitation').click()
      await live(client.page, role)
      return client
    }
    const commenter = await invite('commenter')
    const editor = await invite('editor')
    const viewer = await invite('viewer')
    const outsider = await register(browser, origin, 'guest')
    const a = owner.page,
      b = commenter.page,
      v = viewer.page
    const objects = async () => {
      const data = await request(owner, board + '/objects')
      assert.ok(data && typeof data === 'object' && 'objects' in data)
      return boardObject.array().parse(data.objects)
    }
    const [sticky] = await objects()
    assert.ok(sticky)
    const payload = {
      objectId: sticky.id,
      body: 'Review this',
      id: randomUUID(),
      mentions: [owner.session.user.id, owner.session.user.id],
    }
    const inbox = async (client: typeof owner) =>
      inboxItem.array().parse(await request(client, '/notifications'))
    const list = async () => discussion.parse(await request(owner, threads))
    assert.ok(owner.session.board)
    await request(outsider, threads, 403)
    await request(commenter, '/boards/' + owner.session.board + '/threads', 403)
    await request(owner, '/boards/' + owner.session.board + '/threads', 404, payload)
    await request(commenter, threads, 400, { ...payload, mentions: ['invalid'] })
    await request(commenter, threads, 400, { ...payload, body: 'x'.repeat(2001) })
    await request(commenter, threads, 400, { ...payload, authorId: owner.session.user.id })
    await request(viewer, threads, 403, payload)
    await request(commenter, threads, 400, { ...payload, body: ' ' })
    await request(commenter, threads, 404, { ...payload, objectId: randomUUID() })
    await request(commenter, threads, 409, { ...payload, mentions: [outsider.session.user.id] })
    await request(commenter, board + '/objects/' + sticky.id, 403, { x: 180 }, 'PATCH')
    assert.deepEqual((await list()).comments, [])
    const [saved, again] = await Promise.all([
      request(commenter, threads, 201, payload),
      request(commenter, threads, 201, payload),
    ])
    assert.deepEqual(saved, again)
    const { threadId, commentId } = commentReceipt.parse(saved)
    assert.equal((await list()).comments.length, 1)
    await request(commenter, threads, 409, { ...payload, body: 'different' })
    assert.equal((await inbox(owner)).length, 1)
    assert.equal((await inbox(viewer)).length, 0)
    const path = '/threads/' + threadId + '/comments'
    const reply = { id: randomUUID(), body: 'Follow up', mentions: [viewer.session.user.id] }
    await request(viewer, path, 403, reply)
    await request(editor, path, 409, { ...reply, mentions: [outsider.session.user.id] })
    await request(editor, path, 201, {
      ...reply,
      id: randomUUID(),
      body: 'Editor reply',
      mentions: [],
    })
    await request(outsider, path, 403, reply)
    await Promise.all([request(commenter, path, 201, reply), request(commenter, path, 201, reply)])
    assert.equal((await inbox(viewer)).length, 1)
    await request(commenter, '/notifications/' + commentId, 404, undefined, 'PATCH')
    assert.equal((await list()).comments.filter((row) => row.id === reply.id).length, 1)
    assert.equal(
      (await list()).members.some((member) => member.id === outsider.session.user.id),
      false,
    )
    assert.equal((await inbox(owner))[0]?.read, false)
    assert.deepEqual(await objects(), [sticky])
    await request(owner, board + '/objects/' + sticky.id, 200, { x: 922, y: 201 }, 'PATCH')
    await button(a, 'Notifications').click()
    await a.getByRole('button', { name: /Review this/ }).click()
    await a.getByText('Follow up', { exact: true }).waitFor()
    await a.locator('[data-note][data-x="922"]').waitFor()
    assert.equal((await inbox(owner))[0]?.read, true)
    await button(b, 'Comments').click()
    await b.getByRole('button', { name: /Review this/ }).click()
    await b.getByLabel('Your comment').fill('Can we ship this?')
    await b.getByLabel('Your comment').fill('Can we ship this? @own')
    await button(b, 'Mention owner').click()
    await button(b, 'Reply').click()
    await a.getByText('Can we ship this?', { exact: true }).waitFor()
    assert.equal((await inbox(owner)).length, 2)
    await button(v, 'Comments').click()
    await v.getByRole('button', { name: /Review this/ }).click()
    assert.equal(await v.getByLabel('Your comment').count(), 0)
    await button(b, 'All threads').click()
    await button(b, 'New thread').click()
    await note(b).click()
    await b.getByLabel('Your comment').fill('Separate idea')
    await button(b, 'Post comment').click()
    await b.locator('article[data-comment]').filter({ hasText: 'Separate idea' }).waitFor()
    assert.equal((await list()).threads.length, 2)
    await request(owner, board + '/versions', 201, { label: 'With note' })
    await button(a, 'Close comments').click()
    await a.locator('[data-anchor="' + sticky.id + '"]').click()
    await a.getByText('Review this', { exact: true }).waitFor()
    await button(a, 'Close comments').click()
    await button(a, 'Sticky note').click()
    await a.locator('[data-note]').nth(1).waitFor()
    const second = (await objects()).find((n) => n.id !== sticky.id)
    assert.ok(second)
    const detached = commentReceipt.parse(
      await request(owner, threads, 201, {
        ...payload,
        id: randomUUID(),
        objectId: second.id,
        body: 'Keep after removal',
        mentions: [commenter.session.user.id],
      }),
    )
    const versions = await request(owner, board + '/versions')
    assert.ok(versions && typeof versions === 'object' && 'versions' in versions)
    const [version] = versionSummary.array().parse(versions.versions)
    assert.ok(version)
    await request(owner, board + '/versions/' + version.id + '/restore', 200, undefined, 'POST')
    await a.reload()
    await live(a, 'owner')
    await button(a, 'Comments').click()
    await a.getByRole('button', { name: /Keep after removal/ }).click()
    await a.getByText('Object removed', { exact: true }).waitFor()
    await request(commenter, '/threads/' + detached.threadId + '/comments', 201, {
      ...reply,
      id: randomUUID(),
      body: 'Still here',
    })
    await restart()
    await a.reload()
    await live(a, 'owner')
    assert.equal((await list()).comments.length, 7)
    await button(a, 'Boards').click()
    await button(a, 'Notifications').click()
    await a.getByRole('button', { name: /Can we ship this/ }).click()
    await live(a, 'owner')
    await a
      .locator('article[data-highlight=true]')
      .filter({ hasText: 'Can we ship this?' })
      .waitFor()
    assert.equal((await inbox(owner)).filter((item) => !item.read).length, 0)
    const state = await list()
    assert.ok(
      state.comments.find((c) => c.body === 'Can we ship this?')?.mentions.includes('owner'),
    )
    await request(owner, threads, 404, { ...payload, id: randomUUID(), objectId: second.id })
    await request(owner, board + '/versions', 201, { label: 'After removal' })
    const backups = await request(owner, board + '/versions')
    assert.ok(backups && typeof backups === 'object' && 'versions' in backups)
    const source = versionSummary
      .array()
      .parse(backups.versions)
      .find((item) => item.label === 'Before restore')
    assert.ok(source)
    await request(owner, board + '/versions/' + source.id + '/restore', 200, undefined, 'POST')
    await a.locator('[data-anchor="' + second.id + '"]').waitFor()
    assert.equal(
      (await list()).threads.find((row) => row.objectId === second.id)?.threadId,
      detached.threadId,
    )
    await request(owner, board + '/versions/' + version.id + '/restore', 200, undefined, 'POST')
    assert.equal((await inbox(commenter)).length, 1)
    await db.execute("DELETE FROM board_members WHERE role='commenter'")
    await request(commenter, threads, 403)
    await request(commenter, threads, 403, { ...payload, id: randomUUID() })
    await request(commenter, path, 403, { ...reply, id: randomUUID() })
    await request(commenter, '/notifications/' + detached.commentId, 404, undefined, 'PATCH')
    assert.deepEqual(await inbox(commenter), [])
    assert.deepEqual(await objects(), [{ ...sticky, x: 922, y: 201 }])
  } finally {
    await browser.close()
  }
}

test('object discussions, deduplicated mentions, detached threads and revoked membership', () =>
  withStorage(async ({ url }) => {
    const address = url()
    const storage = connectDatabase(address)
    try {
      await withServers(
        address,
        (origin, restart) => scenario(origin, storage.db, restart),
        'accounts',
      )
    } finally {
      await storage.close()
    }
  }))
