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
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { parseQuotaFromDollars } from '@/lib/format'

import { SettingsPageProvider } from '../../components/settings-page-context'
import type { UpdateOptionRequest } from '../../types'
import { GroupPoliciesSection } from '../group-policies-section'

const STORED_POLICIES = JSON.stringify({
  undergraduate: {
    allowed_models: ['gpt-4o*'],
    denied_models: ['*-realtime*'],
  },
})

function Fixture(props: { value: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <GroupPoliciesSection value={props.value} />
      </SettingsPageProvider>
    </>
  )
}

async function renderSettings(value: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Fixture value={value} /> }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('button', { name: 'Add group policy' })
}

function savedPolicies(): unknown {
  const call = vi
    .mocked(api.put)
    .mock.calls.find(
      ([, body]) =>
        (body as UpdateOptionRequest).key === 'group_policy_setting.policies'
    )
  const body = call?.[1] as UpdateOptionRequest | undefined
  return JSON.parse(String(body?.value))
}

async function openAddDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Add group policy' }))
  return screen.findByRole('dialog')
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: ['default', 'graduate', 'undergraduate'] },
  })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})

describe('Group policy settings', () => {
  it('adds a policy from the dialog and saves one pattern per line', async () => {
    const user = userEvent.setup()
    await renderSettings('')

    const dialog = await openAddDialog(user)
    await user.click(within(dialog).getByRole('combobox', { name: 'Group' }))
    await user.click(await screen.findByRole('option', { name: 'graduate' }))
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Denied models' }),
      ' *opus* {Enter}{Enter}gpt-5-pro'
    )
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(screen.getByText('All models')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    expect(savedPolicies()).toEqual({
      graduate: { allowed_models: [], denied_models: ['*opus*', 'gpt-5-pro'] },
    })
  })

  it('saves a group self refill rule in quota units', async () => {
    const user = userEvent.setup()
    await renderSettings('')

    const dialog = await openAddDialog(user)
    await user.click(within(dialog).getByRole('combobox', { name: 'Group' }))
    await user.click(
      await screen.findByRole('option', { name: 'undergraduate' })
    )
    await user.click(
      within(dialog).getByRole('switch', { name: 'Group self refill rule' })
    )
    fireEvent.change(
      within(dialog).getByRole('spinbutton', { name: /Refill threshold/ }),
      { target: { value: '10' } }
    )
    fireEvent.change(
      within(dialog).getByRole('spinbutton', { name: /Refill target/ }),
      { target: { value: '50' } }
    )
    fireEvent.change(
      within(dialog).getByRole('spinbutton', { name: 'Refills per month' }),
      { target: { value: '3' } }
    )
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(screen.getByText('Refills per month: 3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    expect(savedPolicies()).toEqual({
      undergraduate: {
        allowed_models: [],
        denied_models: [],
        self_refill: {
          enabled: true,
          threshold: parseQuotaFromDollars(10),
          target: parseQuotaFromDollars(50),
          monthly_count_limit: 3,
          monthly_quota_limit: 0,
        },
      },
    })
  })

  it('keeps a self refill target at or below the threshold in the dialog', async () => {
    const user = userEvent.setup()
    await renderSettings('')

    const dialog = await openAddDialog(user)
    await user.click(within(dialog).getByRole('combobox', { name: 'Group' }))
    await user.click(await screen.findByRole('option', { name: 'graduate' }))
    await user.click(
      within(dialog).getByRole('switch', { name: 'Group self refill rule' })
    )
    const target = within(dialog).getByRole('spinbutton', {
      name: /Refill target/,
    })
    fireEvent.change(target, { target: { value: '0' } })
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(target).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('rejects a second policy for a group that already has one', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_POLICIES)

    const dialog = await openAddDialog(user)
    const groupInput = within(dialog).getByRole('combobox', { name: 'Group' })
    await user.click(groupInput)
    await user.click(
      await screen.findByRole('option', { name: 'undergraduate' })
    )
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    expect(
      await within(dialog).findByText('This group already has a policy')
    ).toBeInTheDocument()
    expect(api.put).not.toHaveBeenCalled()
  })

  it('saves an empty object after the last policy is deleted', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_POLICIES)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(screen.getByText('No group policies yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    expect(savedPolicies()).toEqual({})
  })

  it('does not save when nothing changed', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_POLICIES)

    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    expect(api.put).not.toHaveBeenCalled()
  })
})
