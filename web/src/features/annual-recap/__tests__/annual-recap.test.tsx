/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { AnnualRecap } from '..'
import type { AnnualRecap as Recap } from '../api'
import { AnnualRecapBanner } from '../components/annual-recap-banner'

vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))
vi.mock('@visactor/vchart', () => ({
  ThemeManager: { setCurrentTheme: vi.fn() },
}))

const hourlyRequests = Array.from({ length: 24 }, () => 0)
hourlyRequests[2] = 25
hourlyRequests[21] = 75

const recap: Recap = {
  year: 2026,
  data_through: '2026-12-23',
  first_day: '2026-02-03',
  active_days: 14,
  longest_streak: 5,
  total_requests: 100,
  total_tokens: 4_000_000,
  monthly_tokens: [0, 1_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3_000_000],
  peak_day: { date: '2026-12-02', tokens: 2_000_000 },
  hourly_requests: hourlyRequests,
  weekend_requests: 40,
  top_models: [
    { name: 'gpt-6-astra', tokens: 3_000_000 },
    { name: 'gpt-5.5', tokens: 990_000 },
    { name: 'glm-5.2', tokens: 10_000 },
  ],
}

let client: QueryClient

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  cleanup()
  client.clear()
  vi.restoreAllMocks()
})

async function renderWith(component: () => ReactNode, data: Recap | null) {
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValue({ data: { success: true, message: '', data } })
  const router = createRouter({
    routeTree: createRootRoute({ component }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await waitFor(() => expect(get).toHaveBeenCalled())
  return view
}

function factValue(label: string) {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling
}

describe('annual recap', () => {
  it('links to the recap from the banner when the user has one', async () => {
    await renderWith(AnnualRecapBanner, recap)
    expect(
      await screen.findByRole('button', { name: 'View recap' })
    ).toHaveAttribute('href', '/annual-recap')
  })

  it('hides the banner when the user has no recap', async () => {
    const view = await renderWith(AnnualRecapBanner, null)
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(view.container).toHaveTextContent('')
  })

  it('shows calendar dates and shares derived from the report', async () => {
    await renderWith(AnnualRecap, recap)
    expect(await screen.findByText('First request')).toBeVisible()
    expect(factValue('First request')).toHaveTextContent('Feb 3')
    expect(factValue('Busiest day')).toHaveTextContent('December 2')
    expect(factValue('Busiest month')).toHaveTextContent('Dec')
    expect(factValue('Most active hour')).toHaveTextContent('21:00–22:00')
    expect(factValue('Late night (00:00–06:00)')).toHaveTextContent('25%')
    expect(factValue('On weekends')).toHaveTextContent('40%')
    expect(
      screen.getByRole('progressbar', { name: 'gpt-6-astra' })
    ).toHaveAttribute('aria-valuenow', '75')
    expect(screen.getByText(/<1%/)).toBeVisible()
    const table = screen.getByRole('table', { name: 'Tokens by month' })
    expect(within(table).getAllByRole('row')).toHaveLength(12)
  })

  it('shows an empty state when the user opens the page without a recap', async () => {
    await renderWith(AnnualRecap, null)
    expect(
      await screen.findByText('There is no recap for this account')
    ).toBeVisible()
  })
})
