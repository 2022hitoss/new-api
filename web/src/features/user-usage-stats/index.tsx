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
import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'

import { ExportCsvButton } from './components/export-csv-button'
import { ModelMultipliersDialog } from './components/model-multipliers-dialog'
import { UserUsageStatsTable } from './components/user-usage-stats-table'
import { UserUsageStatsToolbar } from './components/user-usage-stats-toolbar'
import {
  userUsageStatsQueryOptions,
  useUserUsageStats,
} from './hooks/use-user-usage-stats'
import { useUserUsageStatsTable } from './hooks/use-user-usage-stats-table'
import { resolveUsageStatsRange } from './lib/time-range'
import type { ModelMultiplier } from './types'

const route = getRouteApi('/_authenticated/user-usage-stats/')

export function UserUsageStats() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const startTime = search.startTime
  const endTime = search.endTime
  const range = useMemo(
    () => resolveUsageStatsRange({ startTime, endTime }),
    [startTime, endTime]
  )
  // Page-only state: the rules reset when the admin leaves the page.
  const [multipliers, setMultipliers] = useState<ModelMultiplier[]>([])
  const queryClient = useQueryClient()
  const { data, isLoading, isFetching } = useUserUsageStats(range, multipliers)
  const { table, columns } = useUserUsageStatsTable(data)

  // Load before switching, so rejected rules leave the current table in place.
  const applyMultipliers = async (rules: ModelMultiplier[]) => {
    await queryClient.fetchQuery(userUsageStatsQueryOptions(range, rules))
    setMultipliers(rules)
  }

  return (
    <SectionPageLayout fixedContent>
      <SectionPageLayout.Title>
        {t('User Usage Statistics')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <div className='flex flex-wrap items-center gap-2'>
          <UserUsageStatsToolbar range={range} />
          <ModelMultipliersDialog
            multipliers={multipliers}
            onApply={applyMultipliers}
          />
          <ExportCsvButton table={table} range={range} />
        </div>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <UserUsageStatsTable
          table={table}
          columns={columns}
          isLoading={isLoading}
          isFetching={isFetching}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
