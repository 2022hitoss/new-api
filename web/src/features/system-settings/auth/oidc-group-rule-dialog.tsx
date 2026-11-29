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
import { useEffect } from 'react'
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

import type { OIDCGroupRule } from './oidc-group-mapping'

const OIDC_GROUP_RULE_FORM_ID = 'oidc-group-rule-form'

type OIDCGroupRuleDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (rule: OIDCGroupRule) => void
  editData: OIDCGroupRule | null
  /** Claim values other rules use; a value maps to one group only. */
  usedValues: string[]
  groupOptions: { value: string; label: string }[]
}

export function OIDCGroupRuleDialog(props: OIDCGroupRuleDialogProps) {
  const { t } = useTranslation()
  const schema = z.object({
    value: z
      .string()
      .trim()
      .min(1, t('Enter a claim value'))
      .refine((value) => !props.usedValues.includes(value), {
        message: t('Another rule already uses this claim value'),
      }),
    group: z.string().trim().min(1, t('Please select a group')),
  })

  const form = useForm<OIDCGroupRule>({
    resolver: zodResolver(schema),
    defaultValues: { value: '', group: '' },
  })

  useEffect(() => {
    form.reset(props.editData ?? { value: '', group: '' })
  }, [props.editData, props.open, form])

  const handleSubmit = (rule: OIDCGroupRule) => {
    props.onSave(rule)
    props.onOpenChange(false)
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.editData ? t('Edit group rule') : t('Add group rule')}
      description={t(
        'Users whose claim holds this value are put in the selected group.'
      )}
      contentClassName='sm:max-w-[500px]'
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
          <Button type='submit' form={OIDC_GROUP_RULE_FORM_ID}>
            {props.editData ? t('Update') : t('Add')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={OIDC_GROUP_RULE_FORM_ID}
          onSubmit={form.handleSubmit(handleSubmit)}
          className='space-y-4'
        >
          <FormField
            control={form.control}
            name='value'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Claim value')}</FormLabel>
                <FormControl>
                  <Input placeholder='org/graduate' {...field} />
                </FormControl>
                <FormDescription>
                  {t('Matched exactly, including letter case.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='group'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Group')}</FormLabel>
                <FormControl>
                  <Combobox
                    options={props.groupOptions}
                    onValueChange={(value) => field.onChange(value ?? '')}
                    value={field.value}
                    className='w-full'
                    placeholder={t('Select a group')}
                    aria-label={t('Group')}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </Form>
    </Dialog>
  )
}
