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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import i18next from 'i18next'
import { useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { getGroups } from '@/features/users/api'
import { getCurrencyLabel } from '@/lib/currency'
import {
  getEditableQuotaStep,
  parseQuotaFromDollars,
  quotaUnitsToEditableAmount,
} from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { safeNumberFieldProps } from '../utils/numeric-field'
import type {
  GroupRefillRule,
  GroupRefillRuleFormValues,
} from './group-refill-rules'
import { GroupSelfRefillFields } from './group-self-refill-fields'

const GROUP_REFILL_RULE_FORM_ID = 'group-refill-rule-form'
const MAX_MONTHLY_REFILLS = 10000

const amount = z
  .number({ error: () => i18next.t('Please enter a valid number') })
  .min(0, { error: () => i18next.t('Must be greater than or equal to 0') })

const schema = z
  .object({
    group: z
      .string()
      .trim()
      .min(1, { error: () => i18next.t('Please select a group') }),
    resetEnabled: z.boolean(),
    resetAmount: amount,
    selfRefillMode: z.enum(['default', 'custom', 'off']),
    threshold: amount,
    target: amount,
    countLimit: amount
      .int({ error: () => i18next.t('Enter a whole number') })
      .max(MAX_MONTHLY_REFILLS, {
        error: () =>
          i18next.t('At most {{count}} refills a month', {
            count: MAX_MONTHLY_REFILLS,
          }),
      }),
    quotaLimit: amount,
  })
  .refine(
    (values) =>
      values.selfRefillMode !== 'custom' || values.target > values.threshold,
    {
      path: ['target'],
      error: () =>
        i18next.t('Refill target must be greater than the threshold'),
    }
  )

function toFormValues(rule: GroupRefillRule | null): GroupRefillRuleFormValues {
  const refill = rule?.selfRefill
  let selfRefillMode: GroupRefillRuleFormValues['selfRefillMode'] = 'default'
  if (refill) selfRefillMode = refill.enabled ? 'custom' : 'off'
  return {
    group: rule?.group ?? '',
    resetEnabled: rule != null && rule.monthlyResetQuota !== null,
    resetAmount: quotaUnitsToEditableAmount(rule?.monthlyResetQuota ?? 0),
    selfRefillMode,
    threshold: quotaUnitsToEditableAmount(refill?.threshold ?? 0),
    target: quotaUnitsToEditableAmount(refill?.target ?? 0),
    countLimit: refill?.monthly_count_limit ?? 0,
    quotaLimit: quotaUnitsToEditableAmount(refill?.monthly_quota_limit ?? 0),
  }
}

function toRule(values: GroupRefillRuleFormValues): GroupRefillRule {
  return {
    group: values.group,
    monthlyResetQuota: values.resetEnabled
      ? parseQuotaFromDollars(values.resetAmount)
      : null,
    selfRefill:
      values.selfRefillMode === 'default'
        ? null
        : {
            enabled: values.selfRefillMode === 'custom',
            threshold: parseQuotaFromDollars(values.threshold),
            target: parseQuotaFromDollars(values.target),
            monthly_count_limit: values.countLimit,
            monthly_quota_limit: parseQuotaFromDollars(values.quotaLimit),
          },
  }
}

type GroupRefillRuleDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (rule: GroupRefillRule) => void
  editData: GroupRefillRule | null
  /** Groups that already have a rule and must not be added twice. */
  configuredGroups: string[]
}

export function GroupRefillRuleDialog(props: GroupRefillRuleDialogProps) {
  const { t } = useTranslation()
  const isEditMode = !!props.editData

  const { data: groupsData } = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    staleTime: 5 * 60 * 1000,
    enabled: props.open && !isEditMode,
  })
  const groupOptions = useMemo(
    () =>
      (groupsData?.data ?? [])
        .filter((group) => !props.configuredGroups.includes(group))
        .map((group) => ({ value: group, label: group })),
    [groupsData, props.configuredGroups]
  )

  const form = useForm<GroupRefillRuleFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(null),
  })
  const resetEnabled = form.watch('resetEnabled')

  useEffect(() => {
    form.reset(toFormValues(props.editData))
  }, [props.editData, props.open, form])

  const handleSubmit = (values: GroupRefillRuleFormValues) => {
    props.onSave(toRule(values))
    props.onOpenChange(false)
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={isEditMode ? t('Edit group rule') : t('Add group rule')}
      description={t(
        'Applies to users whose own group is the selected group, whichever token group a request uses.'
      )}
      contentClassName='sm:max-w-[560px]'
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button type='submit' form={GROUP_REFILL_RULE_FORM_ID}>
            {isEditMode ? t('Update') : t('Add')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={GROUP_REFILL_RULE_FORM_ID}
          onSubmit={(event) => {
            // React bubbles the event out of the dialog portal into the
            // settings form, which would save the page before this rule is in.
            event.stopPropagation()
            void form.handleSubmit(handleSubmit)(event)
          }}
          className='space-y-4'
        >
          <FormField
            control={form.control}
            name='group'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Group')}</FormLabel>
                <FormControl>
                  {isEditMode ? (
                    <Input value={field.value} readOnly disabled />
                  ) : (
                    <Combobox
                      options={groupOptions}
                      onValueChange={(value) => field.onChange(value ?? '')}
                      value={field.value}
                      className='w-full'
                      placeholder={t('Select a group')}
                      aria-label={t('Group')}
                    />
                  )}
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='resetEnabled'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Reset balance monthly')}</FormLabel>
                  <FormDescription>
                    {t(
                      'Every enabled user in this group is reset to this balance at the start of each month, while monthly quota reset is enabled.'
                    )}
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
          {resetEnabled && (
            <FormField
              control={form.control}
              name='resetAmount'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Monthly reset balance ({{currency}})', {
                      currency: getCurrencyLabel(),
                    })}
                  </FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      min={0}
                      step={getEditableQuotaStep()}
                      {...safeNumberFieldProps(field)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <Separator />
          <GroupSelfRefillFields form={form} />
        </form>
      </Form>
    </Dialog>
  )
}
