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
import { Link } from '@tanstack/react-router'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { FadeIn } from '@/components/page-transition'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'

import { annualRecapQueryOptions } from '../api'

/** Entry to the annual recap; renders nothing for users without one. */
export function AnnualRecapBanner() {
  const { t } = useTranslation()
  const { data: recap } = useQuery(annualRecapQueryOptions)

  if (!recap) return null

  return (
    <FadeIn>
      <div className='bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-xs sm:px-5'>
        <div className='flex min-w-0 items-center gap-3'>
          <IconBadge tone='chart-1'>
            <Sparkles />
          </IconBadge>
          <div className='min-w-0'>
            <p className='text-sm font-semibold'>
              {t('Your {{year}} in review', { year: recap.year })}
            </p>
            <p className='text-muted-foreground text-xs'>
              {t('Look back on your year with AI')}
            </p>
          </div>
        </div>
        <Button size='sm' render={<Link to='/annual-recap' />}>
          {t('View recap')}
          <ArrowRight data-icon='inline-end' />
        </Button>
      </div>
    </FadeIn>
  )
}
