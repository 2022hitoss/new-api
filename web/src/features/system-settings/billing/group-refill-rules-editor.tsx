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
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { Button } from '@/components/ui/button'
import { formatQuota } from '@/lib/format'

import { GroupRefillRuleDialog } from './group-refill-rule-dialog'
import {
  parseGroupRefillRules,
  serializeGroupRefillRules,
  type GroupRefillRule,
  type SelfRefillRule,
} from './group-refill-rules'

type GroupRefillRulesEditorProps = {
  /** Stored `quota_refill_setting.group_rules` option value. */
  value: string
  onChange: (value: string) => void
}

function SelfRefillSummary(props: { rule: SelfRefillRule | null }) {
  const { t } = useTranslation()
  if (!props.rule) {
    return <span className='text-muted-foreground'>{t('Default rule')}</span>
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

export function GroupRefillRulesEditor(props: GroupRefillRulesEditorProps) {
  const { t } = useTranslation()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editData, setEditData] = useState<GroupRefillRule | null>(null)

  const rules = useMemo(() => parseGroupRefillRules(props.value), [props.value])
  const configuredGroups = useMemo(
    () => rules.map((rule) => rule.group),
    [rules]
  )
  const withoutGroup = (group: string) =>
    rules.filter((rule) => rule.group !== group)

  return (
    <div className='space-y-4'>
      <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <p className='text-muted-foreground text-sm'>
          {t(
            'Set the monthly reset balance and the self refill rule of each group. Groups without a rule are not reset and use the default self refill rule.'
          )}
        </p>
        <Button
          type='button'
          size='sm'
          className='w-full shrink-0 sm:w-auto'
          onClick={() => {
            setEditData(null)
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
            data={rules}
            getRowKey={(row) => row.group}
            columns={[
              {
                id: 'group',
                header: t('Group'),
                cell: (row) => <span className='font-medium'>{row.group}</span>,
              },
              {
                id: 'monthly-reset',
                header: t('Monthly reset balance'),
                cell: (row) =>
                  row.monthlyResetQuota === null ? (
                    <span className='text-muted-foreground'>
                      {t('Not reset')}
                    </span>
                  ) : (
                    <span className='font-mono text-sm'>
                      {formatQuota(row.monthlyResetQuota)}
                    </span>
                  ),
              },
              {
                id: 'self-refill',
                header: t('Self Refill'),
                cell: (row) => <SelfRefillSummary rule={row.selfRefill} />,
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
                      setEditData(row)
                      setDialogOpen(true)
                    }}
                    onDelete={() =>
                      props.onChange(
                        serializeGroupRefillRules(withoutGroup(row.group))
                      )
                    }
                  />
                ),
              },
            ]}
          />
        </div>
      )}

      <GroupRefillRuleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSave={(rule) =>
          props.onChange(
            serializeGroupRefillRules([...withoutGroup(rule.group), rule])
          )
        }
        editData={editData}
        configuredGroups={configuredGroups}
      />
    </div>
  )
}
