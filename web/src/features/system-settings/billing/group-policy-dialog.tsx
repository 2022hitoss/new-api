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
import { Textarea } from '@/components/ui/textarea'

import { parsePatternLines, type GroupPolicyEntry } from './group-policies'

const GROUP_POLICY_FORM_ID = 'group-policy-form'
const MAX_PATTERN_LENGTH = 200

type GroupPolicyFormValues = {
  group: string
  allowed: string
  denied: string
}

type GroupPolicyDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (entry: GroupPolicyEntry) => void
  editData: GroupPolicyEntry | null
  /** Groups other policies use; a group has one policy only. */
  usedGroups: string[]
  groupOptions: { value: string; label: string }[]
}

function toFormValues(entry: GroupPolicyEntry | null): GroupPolicyFormValues {
  return {
    group: entry?.group ?? '',
    allowed: entry?.allowed_models.join('\n') ?? '',
    denied: entry?.denied_models.join('\n') ?? '',
  }
}

function toEntry(values: GroupPolicyFormValues): GroupPolicyEntry {
  return {
    group: values.group.trim(),
    allowed_models: parsePatternLines(values.allowed),
    denied_models: parsePatternLines(values.denied),
  }
}

export function GroupPolicyDialog(props: GroupPolicyDialogProps) {
  const { t } = useTranslation()
  const patterns = z
    .string()
    .refine(
      (text) =>
        parsePatternLines(text).every(
          (pattern) => pattern.length <= MAX_PATTERN_LENGTH
        ),
      {
        message: t('Each model pattern can have at most {{count}} characters', {
          count: MAX_PATTERN_LENGTH,
        }),
      }
    )
  const schema = z.object({
    group: z
      .string()
      .trim()
      .min(1, t('Please select a group'))
      .refine((group) => !props.usedGroups.includes(group), {
        message: t('This group already has a policy'),
      }),
    allowed: patterns,
    denied: patterns,
  })

  const form = useForm<GroupPolicyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(null),
  })

  useEffect(() => {
    form.reset(toFormValues(props.editData))
  }, [props.editData, props.open, form])

  const handleSubmit = (values: GroupPolicyFormValues) => {
    props.onSave(toEntry(values))
    props.onOpenChange(false)
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.editData ? t('Edit group policy') : t('Add group policy')}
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
          <Button type='submit' form={GROUP_POLICY_FORM_ID}>
            {props.editData ? t('Update') : t('Add')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={GROUP_POLICY_FORM_ID}
          onSubmit={form.handleSubmit(handleSubmit)}
          className='space-y-4'
        >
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
          <FormField
            control={form.control}
            name='allowed'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Allowed models')}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={5}
                    className='font-mono text-sm'
                    placeholder={'gpt-4o*\nclaude-*-haiku*'}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'One model per line. When not empty, the group may call only these models. Leave blank to allow every model.'
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='denied'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Denied models')}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={5}
                    className='font-mono text-sm'
                    placeholder={'*opus*\ngpt-4o-realtime*'}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'One model per line. Denied models are refused even when an allowed pattern matches.'
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <p className='text-muted-foreground text-sm'>
            {t(
              'Patterns ignore letter case. * matches any characters and ? matches one character. A model with @ options or a reasoning suffix is also checked by its base name.'
            )}
          </p>
        </form>
      </Form>
    </Dialog>
  )
}
