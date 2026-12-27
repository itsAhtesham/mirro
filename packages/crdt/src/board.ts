import { resolveLinks } from './drawing.js'
import * as Y from 'yjs'
import { z } from 'zod'

import {
  boardPatch,
  objectId,
  storedObject,
  textLimit,
  validLinks,
  type Note,
  type Patch,
} from './protocol.js'

const newNote = storedObject
  .extend({ text: storedObject.shape.text.max(textLimit) })
  .refine(validLinks)
const local = Symbol('gesture')
const plainText = z.array(z.strictObject({ insert: z.string() }))

// Keep the common prefix and suffix as shared characters, including surrogate pairs.
function editText(text: Y.Text, value: string) {
  const before = Array.from(text.toString())
  const after = Array.from(value)
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let end = 0
  while (
    end < Math.min(before.length, after.length) - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++
  const offset = before.slice(0, start).join('').length
  const removed = before.slice(start, before.length - end).join('').length
  if (removed) text.delete(offset, removed)
  const inserted = after.slice(start, after.length - end).join('')
  if (inserted) text.insert(offset, inserted)
}

// Raised only before a transaction starts, so the caller can continue editing.
export class InvalidPatch extends Error {}

export class Board {
  private readonly doc = new Y.Doc()
  private readonly objects = this.doc.getMap<unknown>('objects')

  snapshot() {
    return Y.encodeStateAsUpdate(this.doc)
  }

  apply(data: Uint8Array) {
    Y.applyUpdate(this.doc, data)
  }

  // Only browser replicas need history. Apply, replay and server writes have other origins.
  private history?: Y.UndoManager
  trackEdits() {
    this.history ??= new Y.UndoManager(this.objects, {
      trackedOrigins: new Set([local]),
      captureTimeout: 0,
    })
    return this.history
  }

  reverse(redo: boolean) {
    const history = this.trackEdits()
    // Yjs normally skips overwritten entries until it finds an inverse. Expose
    // one gesture at a time because REST creations sit between tracked edits.
    const key = redo ? 'redoStack' : 'undoStack'
    const remaining = history[key]
    const step = remaining.pop()
    if (!step) return
    history[key] = [step]
    try {
      let changed = false
      const bytes = this.capture(() => {
        changed = (redo ? history.redo() : history.undo()) !== null
      })
      return changed ? bytes : undefined
    } finally {
      history[key] = remaining
    }
  }

  visibility(id: string, visible: boolean) {
    const map = this.objects.get(this.storedId(id) ?? id)
    if (!(map instanceof Y.Map)) throw new InvalidPatch('Unknown object')
    // Preserve the shared text and identity for edits that arrive during an undo.
    return this.change(() => map.set('hidden', !visible))
  }

  notes(): Note[] {
    if (this.doc.share.size !== 1 || this.doc.store.pendingStructs || this.doc.store.pendingDs) {
      throw new Error('Unexpected root or missing dependencies')
    }
    const notes: Note[] = []
    for (const [id, map] of this.objects) {
      if (!(map instanceof Y.Map)) throw new Error('Invalid object')
      if (map.has('id')) throw new Error('Unexpected identifier')
      const fields: Record<string, unknown> = Object.fromEntries(map.entries())
      const hidden = map.get('hidden')
      if (map.has('hidden') && typeof hidden !== 'boolean') throw new Error('Invalid visibility')
      delete fields.hidden
      const text: unknown = map.get('text')
      if (!(text instanceof Y.Text) || !plainText.safeParse(text.toDelta()).success)
        throw new Error('Expected shared text')
      const note = storedObject.parse({ ...fields, id, text: text.toString() })
      if (!validLinks(note)) throw new Error('Invalid connector')
      if (!hidden) notes.push(note)
    }
    return resolveLinks(notes.sort((a, b) => a.id.localeCompare(b.id)))
  }

  private change(edit: () => void, origin?: symbol) {
    return this.capture(() => this.doc.transact(edit, origin))
  }

  private capture(edit: () => void) {
    // Capture just this transaction. A state-vector diff also resends old deletions.
    let delta: Uint8Array | undefined
    const capture = (bytes: Uint8Array) => {
      delta = bytes
    }
    this.doc.on('update', capture)
    try {
      edit()
      return delta ?? Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(this.doc))
    } finally {
      this.doc.off('update', capture)
    }
  }

  // Older updates may still use a mixed-case Y.Map key. Keep the original shared type.
  storedId(id: string) {
    const canonical = objectId.parse(id)
    if (this.objects.has(canonical)) return canonical
    return [...this.objects.keys()].find((key) => key.toLowerCase() === canonical)
  }

  // Anchor both ends to Yjs characters so remote edits can shift the selection.
  anchorSelection(id: string, start: number, end: number) {
    const map = this.objects.get(this.storedId(id) ?? id)
    const text: unknown = map instanceof Y.Map ? map.get('text') : undefined
    if (!(text instanceof Y.Text)) throw new Error('Unknown text')
    const from = Y.createRelativePositionFromTypeIndex(text, start)
    const to = start === end ? from : Y.createRelativePositionFromTypeIndex(text, end, -1)
    return () => {
      const left = Y.createAbsolutePositionFromRelativePosition(from, this.doc)
      const right = Y.createAbsolutePositionFromRelativePosition(to, this.doc)
      if (left && right) return { start: left.index, end: right.index }
    }
  }

  // Called only on a disposable server replica. Capture one update for the
  // entire result, excluding it from the browser's personal undo stack.
  batch(create: Note[], move: Note[], hide: string[] = []) {
    const moves = move.map((note) => this.prepare(note.id, { x: note.x, y: note.y }))
    const removed = hide.map((id) => {
      const map = this.objects.get(this.storedId(id) ?? id)
      if (!(map instanceof Y.Map)) throw new InvalidPatch('Unknown object')
      return map
    })
    return this.change(() => {
      for (const note of create) this.insert(note)
      for (const update of moves) update()
      for (const map of removed) map.set('hidden', true)
    })
  }
  create(input: Note) {
    return this.change(() => this.insert(input))
  }

  private insert(input: Note) {
    const { id, text, ...fields } = newNote.parse(input)
    if (this.storedId(id)) throw new Error('Duplicate object')
    for (const endpoint of [fields.from, fields.to]) {
      if (!endpoint) continue
      const target = this.objects.get(this.storedId(endpoint) ?? endpoint)
      if (!(target instanceof Y.Map) || target.get('hidden') || target.get('type') === 'connector')
        throw new InvalidPatch('Unknown connector target')
    }
    const map = new Y.Map<unknown>()
    for (const [key, value] of Object.entries(fields)) map.set(key, value)
    map.set('text', new Y.Text(text))
    this.objects.set(id, map)
  }

  patch(id: string, input: Patch) {
    return this.patchMany(new Map([[id, input]]))
  }

  patchMany(patches: ReadonlyMap<string, Patch>) {
    // Validate the whole gesture before mutating any member. Yjs transactions do not roll back.
    const edits = Array.from(patches, ([id, input]) => this.prepare(id, input))
    return this.change(() => {
      for (const edit of edits) edit()
    }, local)
  }

  private prepare(id: string, input: Patch) {
    const result = boardPatch.safeParse(input)
    if (!result.success) throw new InvalidPatch('Invalid note change')
    const changes = result.data
    const map = this.objects.get(this.storedId(id) ?? id)
    if (!(map instanceof Y.Map)) throw new Error('Unknown object')
    const text: unknown = map.get('text')
    if (!(text instanceof Y.Text)) throw new Error('Unknown text')
    if (
      changes.text !== undefined &&
      changes.text.length > textLimit &&
      changes.text.length >= text.length
    )
      throw new InvalidPatch('Shorten the merged note before adding text')
    return () => {
      for (const [key, value] of Object.entries(changes)) {
        if (key !== 'text') map.set(key, value)
      }
      if (changes.text !== undefined) editText(text, changes.text)
    }
  }

  // Incoming binary changes are applied only to a disposable copy. In this prototype
  // socket clients can edit existing notes, while creation goes through REST.
  stage(data: Uint8Array) {
    // Bound each socket insertion independently of the accumulated document length.
    let inserted = 0
    for (const struct of Y.decodeUpdate(data).structs) {
      if (struct instanceof Y.Item && struct.content instanceof Y.ContentString)
        inserted += struct.length
    }
    if (inserted > textLimit) throw new Error('Text update too large')
    const copy = new Board()
    copy.apply(this.snapshot())
    const entries = [...copy.objects.entries()].map(([id, map]) => {
      if (!(map instanceof Y.Map)) throw new Error('Invalid object')
      return {
        id,
        map,
        text: map.get('text'),
        type: map.get('type'),
        from: map.get('from'),
        to: map.get('to'),
      }
    })
    copy.apply(data)
    if (
      entries.length !== copy.objects.size ||
      entries.some(
        ({ id, map, text, type, from, to }) =>
          copy.objects.get(id) !== map ||
          map.get('text') !== text ||
          map.get('type') !== type ||
          map.get('from') !== from ||
          map.get('to') !== to,
      )
    ) {
      throw new Error('Cannot replace shared objects')
    }
    copy.notes()
    return copy
  }
}
