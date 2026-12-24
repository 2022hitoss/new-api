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
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { parseQuotaFromDollars } from '@/lib/format'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { SettingsPageProvider } from '../../components/settings-page-context'
import type { UpdateOptionRequest } from '../../types'
import { QuotaRefillSettingsSection } from '../quota-refill-settings-section'

const THRESHOLD_DISPLAY = 20
const TARGET_DISPLAY = 100

function Fixture(props: { groupRules: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <QuotaRefillSettingsSection
          defaultValues={{
            monthlyResetEnabled: false,
            monthlyResetLastPeriod: '',
            groupRules: props.groupRules,
            selfRefillEnabled: true,
            selfRefillThreshold: parseQuotaFromDollars(THRESHOLD_DISPLAY),
            selfRefillTarget: parseQuotaFromDollars(TARGET_DISPLAY),
          }}
        />
      </SettingsPageProvider>
    </>
  )
}

async function renderSettings(groupRules = '') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <Fixture groupRules={groupRules} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return screen.findByRole('spinbutton', { name: /Refill target/ })
}

function savedOptions(): UpdateOptionRequest[] {
  return vi
    .mocked(api.put)
    .mock.calls.map(([, body]) => body as UpdateOptionRequest)
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: ['default', 'student', 'vip'] },
  })
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
      quotaPerUnit: 500000,
    },
  })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})

afterEach(() => {
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
})

test('shows quota defaults in the display currency and saves the target as quota units', async () => {
  const user = userEvent.setup()
  const target = await renderSettings()
  expect(target).toHaveValue(TARGET_DISPLAY)
  expect(
    screen.getByRole('spinbutton', { name: /Refill threshold/ })
  ).toHaveValue(THRESHOLD_DISPLAY)

  fireEvent.change(target, { target: { value: '300' } })
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))

  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/option/', {
      key: 'quota_refill_setting.self_refill_target',
      value: String(parseQuotaFromDollars(300)),
    })
  )
  expect(api.put).toHaveBeenCalledTimes(1)
})

test('a target at or below the threshold shows a field error and is not saved', async () => {
  const target = await renderSettings()
  fireEvent.change(target, { target: { value: String(THRESHOLD_DISPLAY) } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

  await waitFor(() => expect(target).toHaveAttribute('aria-invalid', 'true'))
  expect(
    screen.getByText('Refill target must be greater than the threshold')
  ).toBeInTheDocument()
  expect(api.put).not.toHaveBeenCalled()
})

test('one group dialog saves the reset balance and the self refill rule before the reset is enabled', async () => {
  const user = userEvent.setup()
  await renderSettings()

  await user.click(
    screen.getByRole('switch', { name: 'Enable monthly quota reset' })
  )
  await user.click(screen.getByRole('button', { name: 'Add group rule' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('combobox', { name: 'Group' }))
  await user.click(await screen.findByRole('option', { name: 'student' }))
  await user.click(
    within(dialog).getByRole('switch', { name: 'Reset balance monthly' })
  )
  fireEvent.change(
    within(dialog).getByRole('spinbutton', { name: /Monthly reset balance/ }),
    { target: { value: '200' } }
  )
  await user.click(
    within(dialog).getByRole('combobox', { name: 'Self Refill' })
  )
  await user.click(await screen.findByRole('option', { name: 'Custom rule' }))
  const fields: [RegExp, string][] = [
    [/Refill threshold/, '10'],
    [/Refill target/, '50'],
    [/Refills per month/, '3'],
  ]
  for (const [name, value] of fields) {
    fireEvent.change(within(dialog).getByRole('spinbutton', { name }), {
      target: { value },
    })
  }
  await user.click(within(dialog).getByRole('button', { name: 'Add' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  expect(api.put).not.toHaveBeenCalled()
  expect(screen.getByText('Refills per month: 3')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Save Changes' }))

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2))
  const [rules, enabled] = savedOptions()
  expect(rules.key).toBe('quota_refill_setting.group_rules')
  expect(JSON.parse(String(rules.value))).toEqual({
    student: {
      monthly_reset_quota: parseQuotaFromDollars(200),
      self_refill: {
        enabled: true,
        threshold: parseQuotaFromDollars(10),
        target: parseQuotaFromDollars(50),
        monthly_count_limit: 3,
        monthly_quota_limit: 0,
      },
    },
  })
  expect(enabled).toEqual({
    key: 'quota_refill_setting.monthly_reset_enabled',
    value: 'true',
  })
})

test('editing a group rule keeps the other groups and drops the parts turned off', async () => {
  const user = userEvent.setup()
  await renderSettings(
    JSON.stringify({
      student: { monthly_reset_quota: 0 },
      vip: { self_refill: { enabled: false } },
    })
  )
  expect(screen.getByText('Not reset')).toBeInTheDocument()
  expect(screen.getByText('Default rule')).toBeInTheDocument()

  await user.click(screen.getAllByRole('button', { name: 'Edit' })[0])
  const dialog = await screen.findByRole('dialog')
  await user.click(
    within(dialog).getByRole('switch', { name: 'Reset balance monthly' })
  )
  await user.click(within(dialog).getByRole('button', { name: 'Update' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(JSON.parse(String(savedOptions()[0].value))).toEqual({
    student: {},
    vip: {
      self_refill: {
        enabled: false,
        threshold: 0,
        target: 0,
        monthly_count_limit: 0,
        monthly_quota_limit: 0,
      },
    },
  })
})

test('a custom rule with a target at or below the threshold stays in the dialog', async () => {
  const user = userEvent.setup()
  await renderSettings(
    JSON.stringify({
      vip: { self_refill: { enabled: true, threshold: 1000, target: 2000 } },
    })
  )
  await user.click(screen.getByRole('button', { name: 'Edit' }))
  const dialog = await screen.findByRole('dialog')
  const target = within(dialog).getByRole('spinbutton', {
    name: /Refill target/,
  })
  fireEvent.change(target, { target: { value: '0' } })
  await user.click(within(dialog).getByRole('button', { name: 'Update' }))

  await waitFor(() => expect(target).toHaveAttribute('aria-invalid', 'true'))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})
