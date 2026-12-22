import { MirroMark } from '@mirro/ui'

export function App() {
  return (
    <main>
      <header>
        <MirroMark />
        Mirro
      </header>
      <section>
        <div className="sketch" aria-hidden="true">
          <span>Sketch</span>
          <svg viewBox="0 0 100 60" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M2 44Q54 -8 95 30m-15 2 15-2-5-15" />
          </svg>
          <span>Build</span>
        </div>
        <h1>Workspace preview</h1>
        <p>The web app is running. The collaborative canvas is still in development.</p>
      </section>
    </main>
  )
}
