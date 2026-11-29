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
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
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
import { Switch } from '@/components/ui/switch'
import { getGroups } from '@/features/users/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  SettingsForm,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'
import {
  OIDC_GROUP_MAPPING_OPTION,
  parseOIDCGroupMapping,
  serializeOIDCGroupMapping,
  type OIDCGroupMapping,
  type OIDCGroupRule,
} from './oidc-group-mapping'
import { OIDCGroupRuleDialog } from './oidc-group-rule-dialog'

const NO_DEFAULT_GROUP = '__none__'

type OIDCGroupSyncSectionProps = {
  /** Stored `oidc.group_mapping` option value. */
  value: string
}

export function OIDCGroupSyncSection(props: OIDCGroupSyncSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const defaults = useMemo(() => parseOIDCGroupMapping(props.value), [props.value])
  const form = useForm<OIDCGroupMapping>({ defaultValues: defaults })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editIndex, setEditIndex] = useState<number | null>(null)

  useEffect(() => {
    form.reset(defaults)
  }, [defaults, form])

  const { data: groupsData } = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    staleTime: 5 * 60 * 1000,
  })
  const groupOptions = useMemo(
    () =>
      (groupsData?.data ?? []).map((group) => ({ value: group, label: group })),
    [groupsData]
  )

  const rules = form.watch('rules')
  const setRules = (next: OIDCGroupRule[]) =>
    form.setValue('rules', next, { shouldDirty: true })
  const moveRule = (index: number, offset: number) => {
    const next = [...rules]
    const [rule] = next.splice(index, 1)
    next.splice(index + offset, 0, rule)
    setRules(next)
  }

  const onSubmit = async (values: OIDCGroupMapping) => {
    const serialized = serializeOIDCGroupMapping(values)
    if (serialized === serializeOIDCGroupMapping(defaults)) return
    await updateOption.mutateAsync({
      key: OIDC_GROUP_MAPPING_OPTION,
      value: serialized,
    })
  }

  return (
    <SettingsSection title={t('OIDC Group Sync')}>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)} autoComplete='off'>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
          />
          <p className='text-muted-foreground text-sm'>
            {t(
              'Set the group of OIDC users from a userinfo claim at every sign-in, so the identity provider decides the group.'
            )}
          </p>
          <FormField
            control={form.control}
            name='enabled'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Sync group at sign-in')}</FormLabel>
                  <FormDescription>
                    {t(
                      'While a subscription that upgraded the group is active, the user keeps that group and returns to the synced group when it ends.'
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
          <FormField
            control={form.control}
            name='claim'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Group claim')}</FormLabel>
                <FormControl>
                  <Input placeholder='groups' {...field} />
                </FormControl>
                <FormDescription>
                  {t(
                    'Path of the userinfo field that holds the groups, such as groups or realm_access.roles. It may be a string or a list.'
                  )}
                </FormDescription>
              </FormItem>
            )}
          />
          <div className='space-y-3'>
            <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
              <p className='text-muted-foreground text-sm'>
                {t(
                  'Rules are tried from top to bottom; the first rule whose value the claim holds sets the group.'
                )}
              </p>
              <Button
                type='button'
                size='sm'
                className='w-full sm:w-auto'
                onClick={() => {
                  setEditIndex(null)
                  setDialogOpen(true)
                }}
              >
                <Plus className='h-4 w-4 sm:mr-2' aria-hidden='true' />
                <span>{t('Add group rule')}</span>
              </Button>
            </div>
            {rules.length === 0 ? (
              <div className='text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm'>
                {t('No group rules yet.')}
              </div>
            ) : (
              <div className='rounded-md border'>
                <StaticDataTable
                  className='rounded-none border-0'
                  data={rules.map((rule, index) => ({ ...rule, index }))}
                  getRowKey={(row) => row.value}
                  columns={[
                    {
                      id: 'value',
                      header: t('Claim value'),
                      cell: (row) => (
                        <span className='font-mono text-sm'>{row.value}</span>
                      ),
                    },
                    {
                      id: 'group',
                      header: t('Group'),
                      cell: (row) => (
                        <span className='font-medium'>{row.group}</span>
                      ),
                    },
                    {
                      id: 'actions',
                      header: t('Actions'),
                      className: 'text-right',
                      cellClassName: 'text-right',
                      cell: (row) => (
                        <div className='flex justify-end gap-1'>
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon-sm'
                            disabled={row.index === 0}
                            aria-label={t('Move up')}
                            onClick={() => moveRule(row.index, -1)}
                          >
                            <ArrowUp aria-hidden='true' />
                          </Button>
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon-sm'
                            disabled={row.index === rules.length - 1}
                            aria-label={t('Move down')}
                            onClick={() => moveRule(row.index, 1)}
                          >
                            <ArrowDown aria-hidden='true' />
                          </Button>
                          <StaticRowActions
                            editLabel={t('Edit')}
                            deleteLabel={t('Delete')}
                            menuLabel={t('Open menu')}
                            onEdit={() => {
                              setEditIndex(row.index)
                              setDialogOpen(true)
                            }}
                            onDelete={() =>
                              setRules(rules.filter((_, i) => i !== row.index))
                            }
                          />
                        </div>
                      ),
                    },
                  ]}
                />
              </div>
            )}
          </div>
          <FormField
            control={form.control}
            name='default_group'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Default group')}</FormLabel>
                <FormControl>
                  <Select
                    items={[
                      { value: NO_DEFAULT_GROUP, label: t('Keep current group') },
                      ...groupOptions,
                    ]}
                    value={field.value || NO_DEFAULT_GROUP}
                    onValueChange={(value) =>
                      field.onChange(value === NO_DEFAULT_GROUP ? '' : value)
                    }
                  >
                    <SelectTrigger aria-label={t('Default group')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        <SelectItem value={NO_DEFAULT_GROUP}>
                          {t('Keep current group')}
                        </SelectItem>
                        {groupOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </FormControl>
                <FormDescription>
                  {t('Set when no rule matches.')}
                </FormDescription>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='deny_unmapped'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Reject unmatched users')}</FormLabel>
                  <FormDescription>
                    {t(
                      'Refuse the sign-in when no rule matches and no default group is set.'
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
        </SettingsForm>
      </Form>
      <OIDCGroupRuleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editData={editIndex === null ? null : rules[editIndex]}
        usedValues={rules
          .filter((_, i) => i !== editIndex)
          .map((rule) => rule.value)}
        groupOptions={groupOptions}
        onSave={(rule) =>
          setRules(
            editIndex === null
              ? [...rules, rule]
              : rules.map((current, i) => (i === editIndex ? rule : current))
          )
        }
      />
    </SettingsSection>
  )
}
