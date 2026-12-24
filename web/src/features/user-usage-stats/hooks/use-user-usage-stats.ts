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
import { queryOptions, useQuery } from '@tanstack/react-query'

import { requireServerSuccess } from '@/lib/server-error-message'
import { dateToUnixTimestamp } from '@/lib/time'

import { getUserUsageStats } from '../api'
import type { UsageStatsRange } from '../lib/time-range'
import type { ModelMultiplier } from '../types'

export function userUsageStatsQueryOptions(
  range: UsageStatsRange,
  multipliers: ModelMultiplier[]
) {
  const startTimestamp = dateToUnixTimestamp(range.start)
  const endTimestamp = dateToUnixTimestamp(range.end)

  return queryOptions({
    queryKey: ['user-usage-stats', startTimestamp, endTimestamp, multipliers],
    queryFn: async () => {
      const response = requireServerSuccess(
        await getUserUsageStats({
          start_timestamp: startTimestamp,
          end_timestamp: endTimestamp,
          model_multipliers:
            multipliers.length > 0 ? JSON.stringify(multipliers) : undefined,
        })
      )
      return response.data ?? []
    },
    staleTime: 60_000,
  })
}

export function useUserUsageStats(
  range: UsageStatsRange,
  multipliers: ModelMultiplier[]
) {
  return useQuery(userUsageStatsQueryOptions(range, multipliers))
}
