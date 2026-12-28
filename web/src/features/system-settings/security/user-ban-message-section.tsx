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
import i18next from 'i18next'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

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

import { SettingsForm } from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'

const USER_BAN_MESSAGE_MAX_LENGTH = 500

const userBanMessageSchema = z.object({
  message: z
    .string()
    .trim()
    .max(USER_BAN_MESSAGE_MAX_LENGTH, {
      error: () =>
        i18next.t('Must be at most {{count}} characters', {
          count: USER_BAN_MESSAGE_MAX_LENGTH,
        }),
    }),
})

type UserBanMessageFormValues = z.infer<typeof userBanMessageSchema>

type UserBanMessageSectionProps = {
  defaultValue: string
}

export function UserBanMessageSection(props: UserBanMessageSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const form = useForm<UserBanMessageFormValues>({
    resolver: zodResolver(userBanMessageSchema),
    defaultValues: { message: props.defaultValue },
  })

  useEffect(() => {
    form.reset({ message: props.defaultValue })
  }, [props.defaultValue, form])

  const onSubmit = async (values: UserBanMessageFormValues) => {
    if (values.message === props.defaultValue) {
      return
    }
    await updateOption.mutateAsync({
      key: 'user_ban_setting.message',
      value: values.message,
    })
  }

  return (
    <SettingsSection title={t('Account ban message')}>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
          />
          <FormField
            control={form.control}
            name='message'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Message for API requests')}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={4}
                    placeholder={t('User has been banned')}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'Returned when a banned user calls the API with an API key. Everyone sees the same text in every language, up to 500 characters. Leave blank to use the default translated message.'
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
