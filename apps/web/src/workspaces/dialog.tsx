import { useRef, useEffect, type ReactNode } from 'react'

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      className="mirro-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <div className="panel-heading">
        <h2>{title}</h2>
        <button className="plain" aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}
