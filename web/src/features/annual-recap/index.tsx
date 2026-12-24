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
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'

import { annualRecapQueryOptions } from './api'
import { AnnualRecapReport } from './components/annual-recap-report'

export function AnnualRecap() {
  const { t } = useTranslation()
  const {
    data: recap,
    isPending,
    isError,
    refetch,
  } = useQuery(annualRecapQueryOptions)

  let content = <EmptyState title={t('There is no recap for this account')} />
  if (isPending) content = <LoadingState />
  else if (isError) content = <ErrorState onRetry={() => void refetch()} />
  else if (recap) content = <AnnualRecapReport recap={recap} />

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        {recap
          ? t('Your {{year}} in review', { year: recap.year })
          : t('Annual recap')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Content>{content}</SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
