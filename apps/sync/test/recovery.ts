import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Board } from '@mirro/crdt'
import { compactBoard, connectDatabase, fixture, loadHistory, schema } from '@mirro/database'
import { openWriter } from '../src/writer.js'

export async function checkRecovery(
  url: () => string,
  restart: () => void,
  restoreBackup: () => string,
) {
  let connection = connectDatabase(url())
  let { db } = connection
  try {
    const { boardId, members } = fixture(2)
    const owner = members.find((member) => member.role === 'owner')
    assert.ok(owner)
    const actor = { ...owner, sessionDigest: null, expiresAt: null }
    const writer = await openWriter(db, boardId)
    const behind = await openWriter(db, boardId)
    const id = randomUUID()
    const creation = {
      kind: 'create',
      note: { id, type: 'sticky', x: 10, y: 10, w: 140, h: 140, text: 'Original' },
    } as const
    await writer.write(actor, id, creation)
    await behind.write(actor, randomUUID(), { kind: 'patch', id, changes: { x: 33 } })
    await writer.write(actor, randomUUID(), { kind: 'patch', id, changes: { y: 44 } })
    const full = new Board()
    for (const change of (await loadHistory(db, boardId)).log) full.apply(change.payload)
    assert.equal(full.notes()[0]?.x, 33)
    assert.equal(full.notes()[0]?.y, 44)
    for (let i = 4; i <= 70; i++) {
      await writer.write(actor, randomUUID(), { kind: 'patch', id, changes: { text: 'Edit ' + i } })
      const last = await db.query.boardUpdates.findFirst({
        where: (row, { and, eq }) => and(eq(row.boardId, boardId), eq(row.sequence, i)),
      })
      assert.ok(last)
      full.apply(last.payload)
    }
    const { board, snapshot, log } = await loadHistory(db, boardId)
    assert.equal(board.head, 70)
    assert.equal(snapshot?.sequence, 64)
    assert.equal(log.length, 6)
    assert.equal((await db.select().from(schema.boardUpdates)).length, 38)
    await connection.close()
    restart()
    connection = connectDatabase(url())
    db = connection.db
    const recovered = await openWriter(db, boardId)
    assert.deepEqual(await recovered.read(actor), full.notes())
    await recovered.write(actor, id, creation)
    assert.equal((await loadHistory(db, boardId)).board.head, 70)
    await db.execute("UPDATE checkpoints SET checksum='invalid' WHERE sequence=64")
    const fallback = await loadHistory(db, boardId)
    assert.equal(fallback.snapshot?.sequence, 32)
    assert.equal(fallback.log.length, 38)
    assert.deepEqual(await (await openWriter(db, boardId)).read(actor), full.notes())
    // Publish an older captured prefix while another transaction appends the tail.
    const captured = new Board()
    assert.ok(fallback.snapshot)
    captured.apply(fallback.snapshot.payload)
    for (const row of fallback.log.slice(0, -2)) captured.apply(row.payload)
    await Promise.all([
      compactBoard(db, boardId, { ...board, head: 68 }, Buffer.from(captured.snapshot())),
      recovered.write(actor, randomUUID(), { kind: 'patch', id, changes: { x: 55 } }),
    ])
    const resumed = await loadHistory(db, boardId)
    assert.equal(resumed.snapshot?.sequence, 68)
    assert.deepEqual(
      resumed.log.map((row) => row.sequence),
      [69, 70, 71],
    )
    const append = resumed.log.at(-1)
    assert.ok(append)
    full.apply(append.payload)
    assert.deepEqual(await (await openWriter(db, boardId)).read(actor), full.notes())
    await db.execute('UPDATE boards SET writer_fence=writer_fence+1')
    await assert.rejects(
      recovered.write(actor, randomUUID(), { kind: 'patch', id, changes: { text: 'Lost' } }),
      { code: 'STALE_BOARD_REVISION' },
    )
    assert.equal(recovered.retired, true)
    assert.deepEqual(await (await openWriter(db, boardId)).read(actor), full.notes())

    // Recover the compacted document from a logical backup, then prove a retry
    // stays idempotent and the restored writer can advance independently.
    const copy = connectDatabase(restoreBackup())
    try {
      const restored = await loadHistory(copy.db, boardId)
      assert.equal(restored.snapshot?.sequence, 68)
      assert.deepEqual(
        restored.log.map((row) => row.sequence),
        [69, 70, 71],
      )
      const fresh = await openWriter(copy.db, boardId)
      assert.deepEqual(await fresh.read(actor), full.notes())
      await fresh.write(actor, id, creation)
      assert.equal((await loadHistory(copy.db, boardId)).board.head, 71)
      await fresh.write(actor, randomUUID(), {
        kind: 'patch',
        id,
        changes: { text: 'Restored copy' },
      })
      const reopened = await openWriter(copy.db, boardId)
      assert.equal((await reopened.read(actor))[0]?.text, 'Restored copy')
      assert.equal((await loadHistory(copy.db, boardId)).board.head, 72)
      assert.equal((await loadHistory(db, boardId)).board.head, 71)
    } finally {
      await copy.close()
    }
  } finally {
    await connection.close()
  }
}
