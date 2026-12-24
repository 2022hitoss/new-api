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
import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getCurrencyLabel } from '@/lib/currency'
import { getEditableQuotaStep } from '@/lib/format'

import { safeNumberFieldProps } from '../utils/numeric-field'
import type { GroupRefillRuleFormValues } from './group-refill-rules'

type GroupSelfRefillFieldsProps = {
  form: UseFormReturn<GroupRefillRuleFormValues>
}

type AmountFieldName = 'threshold' | 'target' | 'countLimit' | 'quotaLimit'

/** Self refill part of the group refill rule dialog. */
export function GroupSelfRefillFields(props: GroupSelfRefillFieldsProps) {
  const { t } = useTranslation()
  const currency = getCurrencyLabel()
  const mode = props.form.watch('selfRefillMode')
  const modeOptions: {
    value: GroupRefillRuleFormValues['selfRefillMode']
    label: string
  }[] = [
    { value: 'default', label: t('Default rule') },
    { value: 'custom', label: t('Custom rule') },
    { value: 'off', label: t('Off') },
  ]

  const amountFields: {
    name: AmountFieldName
    label: string
    description: string
    step: number
  }[] = [
    {
      name: 'threshold',
      label: t('Refill threshold ({{currency}})', { currency }),
      description: t('Refill is allowed while the balance is below this.'),
      step: getEditableQuotaStep(),
    },
    {
      name: 'target',
      label: t('Refill target ({{currency}})', { currency }),
      description: t('A refill sets the balance to this.'),
      step: getEditableQuotaStep(),
    },
    {
      name: 'countLimit',
      label: t('Refills per month'),
      description: t('0 means no limit.'),
      step: 1,
    },
    {
      name: 'quotaLimit',
      label: t('Refill quota per month ({{currency}})', { currency }),
      description: t(
        'Total added by refills in a month. The refill that reaches it adds only the rest. 0 means no limit.'
      ),
      step: getEditableQuotaStep(),
    },
  ]

  return (
    <div className='space-y-4'>
      <FormField
        control={props.form.control}
        name='selfRefillMode'
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Self Refill')}</FormLabel>
            <FormControl>
              <Select
                items={modeOptions}
                value={field.value}
                onValueChange={field.onChange}
              >
                <SelectTrigger className='w-full' aria-label={t('Self Refill')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    {modeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </FormControl>
            <FormDescription>
              {t(
                'A custom rule replaces the default rule for this group and can have monthly limits.'
              )}
            </FormDescription>
          </FormItem>
        )}
      />
      {mode === 'custom' && (
        <div className='grid gap-4 sm:grid-cols-2'>
          {amountFields.map((item) => (
            <FormField
              key={item.name}
              control={props.form.control}
              name={item.name}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{item.label}</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      min={0}
                      step={item.step}
                      {...safeNumberFieldProps(field)}
                    />
                  </FormControl>
                  <FormDescription>{item.description}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}
        </div>
      )}
    </div>
  )
}
