import { useState, type FormEvent } from 'react'
import { commentInput, type Discussion, type CommentInput } from '@mirro/shared'
import { message } from '../workspaces/api.js'

type Member = Discussion['members'][number]
type Props = {
  members: Member[]
  reply: boolean
  post: (input: CommentInput) => Promise<void>
}

export function CommentForm({ members, reply, post }: Props) {
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<Member[]>([])
  const [picker, setPicker] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const match = /(?:^|\s)@([^@\n]*)$/.exec(text)
  function change(value: string, people: Member[]) {
    setText(value)
    setChosen(people)
    setId(crypto.randomUUID())
    setError('')
  }
  function mention(member: Member) {
    change(match ? text.slice(0, text.lastIndexOf('@')) : text, [...chosen, member])
    setPicker(false)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const input = commentInput.safeParse({
      id,
      body: text,
      mentions: chosen.map((member) => member.id),
    })
    if (!input.success) return setError('Enter a comment of up to 2,000 characters.')
    setBusy(true)
    try {
      await post(input.data)
      change('', [])
      setPicker(false)
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  const options = members.filter(
    (member) =>
      !chosen.some((other) => member.id === other.id) &&
      member.displayName.toLowerCase().includes(match?.[1]?.trim().toLowerCase() ?? ''),
  )
  return (
    <form className="comment-form" onSubmit={(event) => void submit(event)}>
      <div className="mention-chips">
        {chosen.map((member) => (
          <button
            type="button"
            key={member.id}
            disabled={busy}
            onClick={() =>
              change(
                text,
                chosen.filter((other) => other.id !== member.id),
              )
            }
            aria-label={'Remove mention ' + member.displayName}
          >
            @{member.displayName} ×
          </button>
        ))}
      </div>
      <textarea
        aria-label="Your comment"
        placeholder={reply ? 'Write a reply…' : 'Write a comment…'}
        value={text}
        maxLength={2000}
        disabled={busy}
        onChange={(event) => change(event.target.value, chosen)}
      />
      {(picker || match) && (
        <div className="mention-options" aria-label="Board members">
          {options.length === 0 && <small>No matching board members</small>}
          {options.map((member) => (
            <button
              key={member.id}
              disabled={busy}
              type="button"
              aria-label={'Mention ' + member.displayName}
              onClick={() => mention(member)}
            >
              @{member.displayName}{' '}
              {members.some(
                (other) => other.id !== member.id && other.displayName === member.displayName,
              ) && <small>{member.id.slice(0, 8)}</small>}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="comment-actions">
        <button
          className="plain"
          type="button"
          aria-label="Mention teammate"
          title="Mention teammate"
          aria-expanded={picker || !!match}
          disabled={busy || chosen.length >= 20}
          onClick={() => setPicker(!picker)}
        >
          @
        </button>
        <button className="primary" disabled={busy || !text.trim()}>
          {busy ? 'Sending…' : reply ? 'Reply' : 'Post comment'}
        </button>
      </div>
    </form>
  )
}
