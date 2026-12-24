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
import { CalendarDays, Clock, Sparkles, Trophy } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  CardStaggerContainer,
  CardStaggerItem,
} from '@/components/page-transition'
import { Progress } from '@/components/ui/progress'
import { TitledCard } from '@/components/ui/titled-card'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatPercent } from '@/lib/format'

import type { AnnualRecap } from '../api'
import { RecapColumnChart } from './recap-column-chart'

const NIGHT_END_HOUR = 6

interface Fact {
  label: string
  value: string
  hint?: string
}

function FactGrid(props: { facts: Fact[] }) {
  return (
    <dl className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
      {props.facts.map((fact) => (
        <div key={fact.label} className='bg-muted/40 rounded-lg px-3 py-2.5'>
          <dt className='text-muted-foreground text-xs'>{fact.label}</dt>
          <dd className='mt-1 text-base font-semibold'>
            {fact.value}
            {fact.hint && (
              <span className='text-muted-foreground ml-2 text-xs font-normal'>
                {fact.hint}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function percentOf(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0
}

function hourRange(hour: number): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(hour)}:00–${pad(hour + 1)}:00`
}

export function AnnualRecapReport(props: { recap: AnnualRecap }) {
  const { recap } = props
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const formatTokens = useCallback(
    (value: number) => formatCompactNumber(value, locale),
    [locale]
  )
  // Report dates are plain calendar days, so they are read and shown as UTC.
  const formatDay = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`)
    )

  const months = useMemo(() => {
    const short = new Intl.DateTimeFormat(locale, {
      month: 'short',
      timeZone: 'UTC',
    })
    const long = new Intl.DateTimeFormat(locale, {
      month: 'long',
      timeZone: 'UTC',
    })
    return recap.monthly_tokens.map((value, index) => {
      const date = new Date(Date.UTC(recap.year, index, 1))
      return { label: short.format(date), name: long.format(date), value }
    })
  }, [locale, recap])
  const hours = useMemo(
    () =>
      recap.hourly_requests.map((value, hour) => ({
        label: String(hour),
        name: hourRange(hour),
        value,
      })),
    [recap]
  )

  const busiestMonth = months.reduce((best, month) =>
    month.value > best.value ? month : best
  )
  const busiestHour = hours.reduce((best, hour) =>
    hour.value > best.value ? hour : best
  )
  const nightRequests = recap.hourly_requests
    .slice(0, NIGHT_END_HOUR)
    .reduce((sum, value) => sum + value, 0)

  const totals: Fact[] = [
    {
      label: t('Total tokens'),
      value: formatTokens(recap.total_tokens),
    },
    {
      label: t('Total requests'),
      value: formatNumber(recap.total_requests, locale),
    },
    {
      label: t('Active days'),
      value: formatNumber(recap.active_days, locale),
    },
    {
      label: t('First request'),
      value: formatDay(recap.first_day, { month: 'short', day: 'numeric' }),
    },
  ]

  return (
    <CardStaggerContainer className='mx-auto flex w-full max-w-4xl flex-col gap-4'>
      <CardStaggerItem>
        <TitledCard
          title={t('Year at a glance')}
          icon={<Sparkles />}
          iconTone='chart-1'
        >
          <dl className='grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4'>
            {totals.map((total) => (
              <div key={total.label}>
                <dt className='text-muted-foreground text-xs'>{total.label}</dt>
                <dd className='mt-1 text-2xl font-semibold tracking-tight sm:text-3xl'>
                  {total.value}
                </dd>
              </div>
            ))}
          </dl>
        </TitledCard>
      </CardStaggerItem>

      <CardStaggerItem>
        <TitledCard
          title={t('Your rhythm')}
          icon={<CalendarDays />}
          iconTone='chart-2'
          contentClassName='flex flex-col gap-5'
        >
          <RecapColumnChart
            title={t('Tokens by month')}
            valueLabel={t('Total tokens')}
            columns={months}
            formatValue={formatTokens}
          />
          <FactGrid
            facts={[
              {
                label: t('Busiest month'),
                value: busiestMonth.label,
                hint: formatTokens(busiestMonth.value),
              },
              {
                label: t('Busiest day'),
                value: formatDay(recap.peak_day.date, {
                  month: 'long',
                  day: 'numeric',
                }),
                hint: formatTokens(recap.peak_day.tokens),
              },
              {
                label: t('Longest streak'),
                value: t('{{count}} days', { count: recap.longest_streak }),
              },
            ]}
          />
        </TitledCard>
      </CardStaggerItem>

      <CardStaggerItem>
        <TitledCard
          title={t('Your habits')}
          icon={<Clock />}
          iconTone='chart-3'
          contentClassName='flex flex-col gap-5'
        >
          <RecapColumnChart
            title={t('Requests by hour of day')}
            valueLabel={t('Requests')}
            columns={hours}
            formatValue={formatTokens}
          />
          <FactGrid
            facts={[
              { label: t('Most active hour'), value: busiestHour.name },
              {
                label: t('Late night (00:00–06:00)'),
                value: formatPercent(
                  percentOf(nightRequests, recap.total_requests)
                ),
              },
              {
                label: t('On weekends'),
                value: formatPercent(
                  percentOf(recap.weekend_requests, recap.total_requests)
                ),
              },
            ]}
          />
        </TitledCard>
      </CardStaggerItem>

      <CardStaggerItem>
        <TitledCard
          title={t('Favorite models')}
          description={t('Share of your total tokens')}
          icon={<Trophy />}
          iconTone='chart-4'
        >
          <ol className='flex flex-col gap-4'>
            {recap.top_models.map((model) => {
              const share = percentOf(model.tokens, recap.total_tokens)
              return (
                <li key={model.name} className='flex flex-col gap-1.5'>
                  <div className='flex items-baseline justify-between gap-3 text-sm'>
                    <span className='min-w-0 font-medium break-all'>
                      {model.name}
                    </span>
                    <span className='text-muted-foreground shrink-0 tabular-nums'>
                      {formatTokens(model.tokens)} ·{' '}
                      {share < 1
                        ? `<${formatPercent(1)}`
                        : formatPercent(share)}
                    </span>
                  </div>
                  <Progress value={share} aria-label={model.name} />
                </li>
              )
            })}
          </ol>
        </TitledCard>
      </CardStaggerItem>

      <CardStaggerItem className='px-4 py-8 text-center'>
        <p className='text-lg font-semibold text-balance sm:text-xl'>
          {t('Thank you for being here in {{year}}.', { year: recap.year })}
        </p>
        <p className='text-muted-foreground mt-2 text-balance'>
          {t('May {{year}} be even better for you!', { year: recap.year + 1 })}
        </p>
        <p className='text-muted-foreground mt-6 text-xs text-balance'>
          {t(
            'Data through {{date}}, Beijing time. Tokens include cached tokens.',
            {
              date: formatDay(recap.data_through, {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              }),
            }
          )}
        </p>
      </CardStaggerItem>
    </CardStaggerContainer>
  )
}
