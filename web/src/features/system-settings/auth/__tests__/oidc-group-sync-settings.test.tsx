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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../components/settings-page-context'
import type { UpdateOptionRequest } from '../../types'
import { OIDCGroupSyncSection } from '../oidc-group-sync-section'

const STORED_MAPPING = JSON.stringify({
  enabled: true,
  claim: 'groups',
  rules: [
    { value: 'org/graduate', group: 'graduate' },
    { value: 'org/undergraduate', group: 'undergraduate' },
  ],
  default_group: '',
  deny_unmapped: true,
})

function Fixture(props: { value: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <OIDCGroupSyncSection value={props.value} />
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
  await screen.findByRole('switch', { name: 'Sync group at sign-in' })
}

function savedMapping(): unknown {
  const call = vi
    .mocked(api.put)
    .mock.calls.find(
      ([, body]) => (body as UpdateOptionRequest).key === 'oidc.group_mapping'
    )
  const body = call?.[1] as UpdateOptionRequest | undefined
  return JSON.parse(String(body?.value))
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: ['default', 'graduate', 'undergraduate'],
    },
  })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})

describe('OIDC group sync settings', () => {
  it('saves the rules in their new order after moving one down', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_MAPPING)

    const [firstMoveDown] = screen.getAllByRole('button', { name: 'Move down' })
    await user.click(firstMoveDown)
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    expect(savedMapping()).toEqual({
      ...JSON.parse(STORED_MAPPING),
      rules: [
        { value: 'org/undergraduate', group: 'undergraduate' },
        { value: 'org/graduate', group: 'graduate' },
      ],
    })
  })

  it('adds a rule from the dialog and saves the enabled mapping', async () => {
    const user = userEvent.setup()
    await renderSettings('')

    await user.click(screen.getByRole('switch', { name: 'Sync group at sign-in' }))
    await user.click(screen.getByRole('button', { name: 'Add group rule' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Claim value' }),
      'org/graduate'
    )
    await user.click(within(dialog).getByRole('combobox', { name: 'Group' }))
    await user.click(await screen.findByRole('option', { name: 'graduate' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    expect(savedMapping()).toEqual({
      enabled: true,
      claim: 'groups',
      rules: [{ value: 'org/graduate', group: 'graduate' }],
      default_group: '',
      deny_unmapped: false,
    })
  })

  it('rejects a claim value another rule already uses', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_MAPPING)

    await user.click(screen.getByRole('button', { name: 'Add group rule' }))
    const dialog = await screen.findByRole('dialog')
    const valueInput = within(dialog).getByRole('textbox', {
      name: 'Claim value',
    })
    await user.type(valueInput, 'org/graduate')
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(valueInput).toHaveAttribute('aria-invalid', 'true'))
    expect(
      within(dialog).getByText('Another rule already uses this claim value')
    ).toBeInTheDocument()
  })

  it('does not save when nothing changed', async () => {
    const user = userEvent.setup()
    await renderSettings(STORED_MAPPING)

    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    expect(api.put).not.toHaveBeenCalled()
  })
})
