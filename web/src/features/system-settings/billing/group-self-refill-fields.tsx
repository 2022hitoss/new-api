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
import { Switch } from '@/components/ui/switch'
import { getCurrencyLabel } from '@/lib/currency'
import { getEditableQuotaStep } from '@/lib/format'

import {
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { safeNumberFieldProps } from '../utils/numeric-field'
import type { GroupPolicyFormValues } from './group-policies'

type GroupSelfRefillFieldsProps = {
  form: UseFormReturn<GroupPolicyFormValues>
}

type AmountFieldName =
  | 'refillThreshold'
  | 'refillTarget'
  | 'refillCountLimit'
  | 'refillQuotaLimit'

/** Self refill part of the group policy dialog. */
export function GroupSelfRefillFields(props: GroupSelfRefillFieldsProps) {
  const { t } = useTranslation()
  const currency = getCurrencyLabel()
  const custom = props.form.watch('refillCustom')
  const enabled = props.form.watch('refillEnabled')

  const amountFields: {
    name: AmountFieldName
    label: string
    description: string
    step: number
  }[] = [
    {
      name: 'refillThreshold',
      label: t('Refill threshold ({{currency}})', { currency }),
      description: t('Refill is allowed while the balance is below this.'),
      step: getEditableQuotaStep(),
    },
    {
      name: 'refillTarget',
      label: t('Refill target ({{currency}})', { currency }),
      description: t('A refill sets the balance to this.'),
      step: getEditableQuotaStep(),
    },
    {
      name: 'refillCountLimit',
      label: t('Refills per month'),
      description: t('0 means no limit.'),
      step: 1,
    },
    {
      name: 'refillQuotaLimit',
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
        name='refillCustom'
        render={({ field }) => (
          <SettingsSwitchItem>
            <SettingsSwitchContent>
              <FormLabel>{t('Group self refill rule')}</FormLabel>
              <FormDescription>
                {t(
                  'Replace the global self refill setting for this group. When off, the group uses the global setting without monthly limits.'
                )}
              </FormDescription>
            </SettingsSwitchContent>
            <FormControl>
              <Switch checked={field.value} onCheckedChange={field.onChange} />
            </FormControl>
          </SettingsSwitchItem>
        )}
      />
      {custom && (
        <FormField
          control={props.form.control}
          name='refillEnabled'
          render={({ field }) => (
            <SettingsSwitchItem>
              <SettingsSwitchContent>
                <FormLabel>{t('Allow self refill')}</FormLabel>
                <FormDescription>
                  {t('When off, users in this group cannot refill at all.')}
                </FormDescription>
              </SettingsSwitchContent>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </SettingsSwitchItem>
          )}
        />
      )}
      {custom && enabled && (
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
