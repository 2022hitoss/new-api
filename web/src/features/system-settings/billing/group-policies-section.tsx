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
import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { Button } from '@/components/ui/button'
import { getGroups } from '@/features/users/api'
import { formatQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'
import {
  GROUP_POLICIES_OPTION,
  parseGroupPolicies,
  serializeGroupPolicies,
  type GroupPolicyEntry,
  type SelfRefillRule,
} from './group-policies'
import { GroupPolicyDialog } from './group-policy-dialog'

type GroupPoliciesSectionProps = {
  /** Stored `group_policy_setting.policies` option value. */
  value: string
}

function PatternList(props: { patterns: string[]; emptyText: string }) {
  if (props.patterns.length === 0) {
    return <span className='text-muted-foreground'>{props.emptyText}</span>
  }
  return (
    <span className='font-mono text-sm break-all'>
      {props.patterns.join(', ')}
    </span>
  )
}

function SelfRefillSummary(props: { rule: SelfRefillRule | null }) {
  const { t } = useTranslation()
  if (!props.rule) {
    return <span className='text-muted-foreground'>{t('Global setting')}</span>
  }
  if (!props.rule.enabled) {
    return <span className='text-muted-foreground'>{t('Off')}</span>
  }
  const limits = [
    props.rule.monthly_count_limit > 0
      ? t('Refills per month: {{limit}}', {
          limit: props.rule.monthly_count_limit,
        })
      : '',
    props.rule.monthly_quota_limit > 0
      ? t('Refill quota per month: {{quota}}', {
          quota: formatQuota(props.rule.monthly_quota_limit),
        })
      : '',
  ].filter(Boolean)
  return (
    <div className='flex flex-col text-sm'>
      <span>
        {t('Below {{threshold}}, refill to {{target}}', {
          threshold: formatQuota(props.rule.threshold),
          target: formatQuota(props.rule.target),
        })}
      </span>
      <span className='text-muted-foreground'>
        {limits.length > 0 ? limits.join(' · ') : t('No monthly limit')}
      </span>
    </div>
  )
}

export function GroupPoliciesSection(props: GroupPoliciesSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const defaults = useMemo(() => parseGroupPolicies(props.value), [props.value])
  const form = useForm<{ entries: GroupPolicyEntry[] }>({
    defaultValues: { entries: defaults },
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editIndex, setEditIndex] = useState<number | null>(null)

  useEffect(() => {
    form.reset({ entries: defaults })
  }, [defaults, form])

  const entries = form.watch('entries')
  const setEntries = (next: GroupPolicyEntry[]) =>
    form.setValue('entries', next, { shouldDirty: true })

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

  const onSave = async () => {
    const serialized = serializeGroupPolicies(entries)
    if (serialized === serializeGroupPolicies(defaults)) return
    await updateOption.mutateAsync({
      key: GROUP_POLICIES_OPTION,
      value: serialized,
    })
  }

  return (
    <SettingsSection title={t('Group Policies')}>
      <SettingsPageFormActions
        onSave={() => void onSave()}
        isSaving={updateOption.isPending}
      />
      <div className='space-y-3'>
        <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
          <p className='text-muted-foreground text-sm'>
            {t(
              'Limit the models each user group may call. Model lists stay visible; a request for a model the policy refuses is rejected with HTTP 403. Groups without a policy may call every model.'
            )}{' '}
            {t(
              'A group can also have its own self refill rule with monthly limits; other groups use the global self refill setting.'
            )}
          </p>
          <Button
            type='button'
            size='sm'
            className='w-full shrink-0 sm:w-auto'
            onClick={() => {
              setEditIndex(null)
              setDialogOpen(true)
            }}
          >
            <Plus className='h-4 w-4 sm:mr-2' aria-hidden='true' />
            <span>{t('Add group policy')}</span>
          </Button>
        </div>
        {entries.length === 0 ? (
          <div className='text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm'>
            {t('No group policies yet.')}
          </div>
        ) : (
          <div className='rounded-md border'>
            <StaticDataTable
              className='rounded-none border-0'
              data={entries.map((entry, index) => ({ ...entry, index }))}
              getRowKey={(row) => row.group}
              columns={[
                {
                  id: 'group',
                  header: t('Group'),
                  cell: (row) => (
                    <span className='font-medium'>{row.group}</span>
                  ),
                },
                {
                  id: 'allowed',
                  header: t('Allowed models'),
                  cell: (row) => (
                    <PatternList
                      patterns={row.allowed_models}
                      emptyText={t('All models')}
                    />
                  ),
                },
                {
                  id: 'denied',
                  header: t('Denied models'),
                  cell: (row) => (
                    <PatternList
                      patterns={row.denied_models}
                      emptyText={t('None')}
                    />
                  ),
                },
                {
                  id: 'self-refill',
                  header: t('Self Refill'),
                  cell: (row) => <SelfRefillSummary rule={row.self_refill} />,
                },
                {
                  id: 'actions',
                  header: t('Actions'),
                  className: 'text-right',
                  cellClassName: 'text-right',
                  cell: (row) => (
                    <StaticRowActions
                      editLabel={t('Edit')}
                      deleteLabel={t('Delete')}
                      menuLabel={t('Open menu')}
                      onEdit={() => {
                        setEditIndex(row.index)
                        setDialogOpen(true)
                      }}
                      onDelete={() =>
                        setEntries(entries.filter((_, i) => i !== row.index))
                      }
                    />
                  ),
                },
              ]}
            />
          </div>
        )}
      </div>
      <GroupPolicyDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editData={editIndex === null ? null : entries[editIndex]}
        usedGroups={entries
          .filter((_, i) => i !== editIndex)
          .map((entry) => entry.group)}
        groupOptions={groupOptions}
        onSave={(entry) =>
          setEntries(
            editIndex === null
              ? [...entries, entry]
              : entries.map((current, i) => (i === editIndex ? entry : current))
          )
        }
      />
    </SettingsSection>
  )
}
