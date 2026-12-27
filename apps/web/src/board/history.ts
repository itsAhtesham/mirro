import type { Board, Patch } from '@mirro/crdt'
// REST creation is confirmed by the server. Other gestures use Yjs history.
type Step = { kind: 'create'; id: string } | { kind: 'edit'; ids: string[] }

export class PersonalHistory {
  private readonly undo: Step[] = []
  private readonly redo: Step[] = []
  constructor(private readonly doc: Board) {}
  get canUndo() {
    return this.undo.length > 0
  }
  get canRedo() {
    return this.redo.length > 0
  }
  reset() {
    this.undo.length = 0
    this.redo.length = 0
    this.doc.trackEdits().clear()
  }
  created(id: string) {
    this.undo.push({ kind: 'create', id })
    this.redo.length = 0
    this.doc.trackEdits().clear(false, true)
  }
  gesture(changes: ReadonlyMap<string, Patch>) {
    const history = this.doc.trackEdits()
    const before = history.undoStack.length

    const bytes = this.doc.patchMany(changes)
    if (history.undoStack.length === before) return
    const ids = [...changes.keys()]
    this.undo.push({ kind: 'edit', ids })
    this.redo.length = 0
    return { bytes, ids }
  }
  reverse(forward: boolean) {
    const source = forward ? this.redo : this.undo
    const destination = forward ? this.undo : this.redo
    while (source.length) {
      const step = source.pop()
      if (!step) return
      if (step.kind === 'create') {
        destination.push(step)
        return { bytes: this.doc.visibility(step.id, forward), ids: [step.id] }
      }
      const bytes = this.doc.reverse(forward)
      if (!bytes) continue
      destination.push(step)
      return { bytes, ids: step.ids }
    }
  }
}
