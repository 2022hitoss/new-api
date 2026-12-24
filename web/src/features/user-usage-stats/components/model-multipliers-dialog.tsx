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
import { Percent, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'

import type { ModelMultiplier } from '../types'

const FORM_ID = 'model-multipliers-form'
// Same limits as ParseUsageModelMultipliers in model/user_usage_stats.go.
const MAX_RULES = 20
const MAX_REGEX_LENGTH = 128
const MAX_MULTIPLIER = 1000

const EMPTY_RULE = { model_regex: '', multiplier: '' }

type ModelMultipliersForm = { rules: (typeof EMPTY_RULE)[] }

type ModelMultipliersDialogProps = {
  multipliers: ModelMultiplier[]
  /** Rejects when the server refuses the rules; the dialog then stays open. */
  onApply: (multipliers: ModelMultiplier[]) => Promise<void>
}

export function ModelMultipliersDialog(props: ModelMultipliersDialogProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  const schema = z.object({
    rules: z.array(
      z.object({
        model_regex: z.string().trim().min(1, t('Model regex cannot be empty')),
        multiplier: z
          .string()
          .trim()
          .refine(
            (value) =>
              value !== '' &&
              Number(value) >= 0 &&
              Number(value) <= MAX_MULTIPLIER,
            {
              message: t('Enter a multiplier between 0 and {{max}}', {
                max: MAX_MULTIPLIER,
              }),
            }
          ),
      })
    ),
  })
  const form = useForm<ModelMultipliersForm>({
    resolver: zodResolver(schema),
    defaultValues: { rules: [] },
  })
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'rules',
  })
  const isSubmitting = form.formState.isSubmitting

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const rules = props.multipliers.map((rule) => ({
        model_regex: rule.model_regex,
        multiplier: String(rule.multiplier),
      }))
      form.reset({ rules: rules.length > 0 ? rules : [EMPTY_RULE] })
    }
    setOpen(nextOpen)
  }

  const handleSubmit = async (values: ModelMultipliersForm) => {
    try {
      await props.onApply(
        values.rules.map((rule) => ({
          model_regex: rule.model_regex,
          multiplier: Number(rule.multiplier),
        }))
      )
    } catch {
      // The query client already shows the server's reason; keep the input.
      return
    }
    setOpen(false)
  }

  return (
    <>
      <Button
        type='button'
        variant='outline'
        onClick={() => handleOpenChange(true)}
      >
        <Percent aria-hidden='true' />
        {props.multipliers.length > 0
          ? t('Model multipliers ({{total}})', {
              total: props.multipliers.length,
            })
          : t('Model multipliers')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        title={t('Model multipliers')}
        description={t(
          'Multiply the cost of models whose name matches a regular expression. Letter case is ignored, and the first matching rule applies. Only the statistics on this page change, not billing.'
        )}
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              onClick={() => handleOpenChange(false)}
            >
              {t('Cancel')}
            </Button>
            <Button type='submit' form={FORM_ID} disabled={isSubmitting}>
              {t('Apply')}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form
            id={FORM_ID}
            onSubmit={form.handleSubmit(handleSubmit)}
            className='space-y-4'
          >
            {fields.length === 0 && (
              <p className='text-muted-foreground text-sm'>
                {t('No rules yet')}
              </p>
            )}
            {fields.map((item, index) => (
              <div key={item.id} className='flex items-start gap-2'>
                <FormField
                  control={form.control}
                  name={`rules.${index}.model_regex`}
                  render={({ field }) => (
                    <FormItem className='min-w-0 flex-1'>
                      <FormLabel>{t('Model Regex')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder='^gpt-5'
                          maxLength={MAX_REGEX_LENGTH}
                          className='font-mono'
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`rules.${index}.multiplier`}
                  render={({ field }) => (
                    <FormItem className='w-28 shrink-0'>
                      <FormLabel>{t('Multiplier')}</FormLabel>
                      <FormControl>
                        <Input
                          type='number'
                          step='any'
                          placeholder='1'
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  className='mt-5.5 shrink-0'
                  aria-label={t('Delete rule')}
                  onClick={() => remove(index)}
                >
                  <Trash2 aria-hidden='true' />
                </Button>
              </div>
            ))}
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={fields.length >= MAX_RULES}
              onClick={() => append(EMPTY_RULE)}
            >
              <Plus aria-hidden='true' />
              {t('Add rule')}
            </Button>
          </form>
        </Form>
      </Dialog>
    </>
  )
}
