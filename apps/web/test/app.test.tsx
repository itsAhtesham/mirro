import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { App } from '../src/app.js'

it('renders the Mirro workspace preview', () => {
  const html = renderToStaticMarkup(<App />)
  expect(html).toContain('Mirro')
  expect(html).toContain('<h1>Workspace preview</h1>')
})
