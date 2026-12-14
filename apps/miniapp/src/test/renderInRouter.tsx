import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

/**
 * Static markup for a tree that holds a `Link`, which needs a router above it,
 * or a component that saves through React Query (Today's "Rock right now?"
 * row, #766), which needs a client. A fresh client per render: nothing is
 * fetched in static markup, and no test sees another's cache.
 */
export function renderInRouter(node: ReactElement): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  )
}
