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
import { VChart } from '@visactor/react-vchart'
import { useMemo } from 'react'

import { useThemeColor } from '@/lib/theme-color'
import { useChartTheme } from '@/lib/use-chart-theme'
import { VCHART_OPTION } from '@/lib/vchart'

export interface RecapColumn {
  /** Axis label. */
  label: string
  /** Full name for the tooltip and the text alternative. */
  name: string
  value: number
}

interface RecapColumnChartProps {
  title: string
  valueLabel: string
  columns: RecapColumn[]
  formatValue: (value: number) => string
}

/** Single-series column chart that emphasizes its highest column. */
export function RecapColumnChart(props: RecapColumnChartProps) {
  const { title, valueLabel, columns, formatValue } = props
  const { resolvedTheme, themeReady } = useChartTheme()
  const barColor = useThemeColor('--chart-1')
  const textColor = useThemeColor('--muted-foreground')
  const gridColor = useThemeColor('--border')

  const spec = useMemo(() => {
    const max = Math.max(...columns.map((column) => column.value))
    return {
      type: 'bar' as const,
      data: [
        {
          id: 'recap',
          values: columns.map((column) => ({
            ...column,
            peak: column.value === max,
          })),
        },
      ],
      xField: 'label',
      yField: 'value',
      barMaxWidth: 24,
      bar: {
        style: {
          fill: barColor,
          fillOpacity: (datum: { peak?: boolean }) => (datum.peak ? 1 : 0.4),
          cornerRadius: [4, 4, 0, 0],
        },
      },
      legends: { visible: false },
      axes: [
        {
          orient: 'bottom',
          label: { style: { fill: textColor, fontSize: 11 }, autoHide: true },
          tick: { visible: false },
          domainLine: { style: { stroke: gridColor } },
        },
        {
          orient: 'left',
          tick: { tickCount: 4 },
          label: {
            formatMethod: (value: number | string) =>
              formatValue(Number(value)),
            style: { fill: textColor, fontSize: 11 },
          },
          grid: { visible: true, style: { stroke: gridColor, lineDash: [0] } },
        },
      ],
      tooltip: {
        mark: { visible: false },
        dimension: {
          title: { value: (datum?: { name?: string }) => datum?.name ?? '' },
          content: [
            {
              key: valueLabel,
              value: (datum?: { value?: number }) =>
                formatValue(datum?.value ?? 0),
            },
          ],
        },
      },
      animationAppear: { duration: 500 },
      background: 'transparent',
    }
  }, [barColor, columns, formatValue, gridColor, textColor, valueLabel])

  return (
    <figure>
      <figcaption className='text-muted-foreground mb-2 text-xs font-medium'>
        {title}
      </figcaption>
      <div className='h-56 sm:h-64' aria-hidden='true'>
        {themeReady && barColor && (
          <VChart
            key={resolvedTheme}
            spec={{
              ...spec,
              theme: resolvedTheme === 'dark' ? 'dark' : 'light',
            }}
            option={VCHART_OPTION}
          />
        )}
      </div>
      <table className='sr-only'>
        <caption>{title}</caption>
        <tbody>
          {columns.map((column) => (
            <tr key={column.name}>
              <th scope='row'>{column.name}</th>
              <td>{formatValue(column.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
