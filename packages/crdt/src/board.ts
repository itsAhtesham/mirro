import * as Y from 'yjs'
import { z } from 'zod'

import {
  boardPatch,
  noteInput,
  objectId,
  sticky,
  textLimit,
  type Note,
  type Patch,
} from './protocol.js'

const newNote = noteInput.extend({ id: objectId })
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

  notes(): Note[] {
    if (this.doc.share.size !== 1 || this.doc.store.pendingStructs || this.doc.store.pendingDs) {
      throw new Error('Unexpected root or missing dependencies')
    }
    const notes: Note[] = []
    for (const [id, map] of this.objects) {
      if (!(map instanceof Y.Map) || map.size !== 6) throw new Error('Invalid object')
      const text: unknown = map.get('text')
      if (!(text instanceof Y.Text) || !plainText.safeParse(text.toDelta()).success)
        throw new Error('Expected shared text')
      notes.push(
        sticky.parse({
          id,
          type: map.get('type'),
          x: map.get('x'),
          y: map.get('y'),
          w: map.get('w'),
          h: map.get('h'),
          text: text.toString(),
        }),
      )
    }
    return notes.sort((a, b) => a.id.localeCompare(b.id))
  }

  private change(edit: () => void) {
    // Capture just this transaction. A state-vector diff also resends old deletions.
    let delta: Uint8Array | undefined
    const capture = (bytes: Uint8Array) => {
      delta = bytes
    }
    this.doc.on('update', capture)
    try {
      this.doc.transact(edit)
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

  create(input: Note) {
    const { id, text, ...fields } = newNote.parse(input)
    if (this.storedId(id)) throw new Error('Duplicate object')
    return this.change(() => {
      const map = new Y.Map<unknown>()
      for (const [key, value] of Object.entries(fields)) map.set(key, value)
      map.set('text', new Y.Text(text))
      this.objects.set(id, map)
    })
  }

  patch(id: string, input: Patch) {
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
    return this.change(() => {
      for (const [key, value] of Object.entries(changes)) {
        if (key !== 'text') map.set(key, value)
      }
      if (changes.text !== undefined) editText(text, changes.text)
    })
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
      return { id, map, text: map.get('text') }
    })
    copy.apply(data)
    if (
      entries.length !== copy.objects.size ||
      entries.some(({ id, map, text }) => copy.objects.get(id) !== map || map.get('text') !== text)
    ) {
      throw new Error('Cannot replace shared objects')
    }
    copy.notes()
    return copy
  }
}
