import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import DashboardLayout from './DashboardLayout'

describe('React Router 7 navigation compatibility', () => {
  it('renders actual dashboard NavLink active state and nested Outlet route', () => {
    const markup = renderToStaticMarkup(createElement(
      MemoryRouter,
      { initialEntries: ['/contacts'] },
      createElement(Routes, null,
        createElement(Route, { element: createElement(DashboardLayout) },
          createElement(Route, { path: '/contacts', element: createElement('p', null, 'route fixture') }),
        ),
      ),
    ))
    const anchors = markup.match(/<a\b[^>]*>/g) ?? []
    for (const route of ['/dashboard', '/contacts', '/properties', '/workflows', '/agents', '/settings']) {
      expect(anchors.some(anchor => anchor.includes('href="' + route + '"'))).toBe(true)
    }
    expect(anchors.find(anchor => anchor.includes('href="/contacts"'))).toContain('aria-current="page"')
    expect(anchors.filter(anchor => anchor.includes('aria-current="page"'))).toHaveLength(1)
    expect(markup).toContain('route fixture')
  })
})
