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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { ModelMultipliersDialog } from '../components/model-multipliers-dialog'

const RULES = [
  { model_regex: '^gpt-', multiplier: 2 },
  { model_regex: 'claude', multiplier: 0.5 },
]

test('applies several rules and closes the dialog', async () => {
  const user = userEvent.setup()
  const onApply = vi.fn().mockResolvedValue(undefined)
  render(<ModelMultipliersDialog multipliers={[]} onApply={onApply} />)

  await user.click(screen.getByRole('button', { name: 'Model multipliers' }))
  await user.type(screen.getByLabelText('Model Regex'), '^gpt-')
  await user.type(screen.getByLabelText('Multiplier'), '2')
  await user.click(screen.getByRole('button', { name: 'Add rule' }))
  await user.type(screen.getAllByLabelText('Model Regex')[1], 'claude')
  await user.type(screen.getAllByLabelText('Multiplier')[1], '0.5')
  await user.click(screen.getByRole('button', { name: 'Apply' }))

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  expect(onApply).toHaveBeenCalledExactlyOnceWith(RULES)
})

test('blocks an empty regex and an out-of-range multiplier', async () => {
  const user = userEvent.setup()
  const onApply = vi.fn()
  render(<ModelMultipliersDialog multipliers={[]} onApply={onApply} />)

  await user.click(screen.getByRole('button', { name: 'Model multipliers' }))
  await user.type(screen.getByLabelText('Multiplier'), '-1')
  await user.click(screen.getByRole('button', { name: 'Apply' }))

  expect(await screen.findByText('Model regex cannot be empty')).toBeVisible()
  expect(screen.getByLabelText('Multiplier')).toBeInvalid()
  expect(onApply).not.toHaveBeenCalled()
})

test('keeps the dialog and its input open when the server rejects the rules', async () => {
  const user = userEvent.setup()
  const onApply = vi.fn().mockRejectedValue(new Error('invalid regex'))
  render(<ModelMultipliersDialog multipliers={[]} onApply={onApply} />)

  await user.click(screen.getByRole('button', { name: 'Model multipliers' }))
  await user.type(screen.getByLabelText('Model Regex'), 'gpt(')
  await user.type(screen.getByLabelText('Multiplier'), '2')
  await user.click(screen.getByRole('button', { name: 'Apply' }))

  await waitFor(() => expect(onApply).toHaveBeenCalledOnce())
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
  })
  expect(screen.getByLabelText('Model Regex')).toHaveValue('gpt(')
})

test('shows the active rule count and clears the rules once all are deleted', async () => {
  const user = userEvent.setup()
  const onApply = vi.fn().mockResolvedValue(undefined)
  render(<ModelMultipliersDialog multipliers={RULES} onApply={onApply} />)

  await user.click(
    screen.getByRole('button', { name: /^Model multipliers \(/ })
  )
  await user.click(screen.getAllByRole('button', { name: 'Delete rule' })[0])
  await user.click(screen.getByRole('button', { name: 'Delete rule' }))
  await user.click(screen.getByRole('button', { name: 'Apply' }))

  await waitFor(() => expect(onApply).toHaveBeenCalledExactlyOnceWith([]))
})
