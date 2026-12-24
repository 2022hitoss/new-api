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
import { safeJsonParseWithValidation } from '../utils/json-parser'
import { isObjectRecord } from '../utils/json-validators'

/** Quota values are internal quota units; a zero monthly limit is no limit. */
export type SelfRefillRule = {
  enabled: boolean
  threshold: number
  target: number
  monthly_count_limit: number
  monthly_quota_limit: number
}

/** How the balance of users in one group is refilled. */
export type GroupRefillRule = {
  group: string
  /** Null leaves the group out of the monthly reset. */
  monthlyResetQuota: number | null
  /** Null keeps the default self refill rule. */
  selfRefill: SelfRefillRule | null
}

/**
 * Values of the rule dialog. Quota fields are amounts in the display currency
 * and become quota units on save.
 */
export type GroupRefillRuleFormValues = {
  group: string
  resetEnabled: boolean
  resetAmount: number
  selfRefillMode: 'default' | 'custom' | 'off'
  threshold: number
  target: number
  countLimit: number
  quotaLimit: number
}

function toQuota(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0
}

/** Reads the stored `quota_refill_setting.group_rules` option. */
export function parseGroupRefillRules(value: string): GroupRefillRule[] {
  const parsed = safeJsonParseWithValidation<Record<string, unknown>>(value, {
    fallback: {},
    validator: isObjectRecord,
    validatorMessage: 'Group refill rules must be a JSON object',
    context: 'group refill rules',
  })
  return Object.entries(parsed)
    .flatMap(([group, rule]) => {
      if (!isObjectRecord(rule)) return []
      const selfRefill = rule.self_refill
      return [
        {
          group,
          monthlyResetQuota:
            typeof rule.monthly_reset_quota === 'number'
              ? toQuota(rule.monthly_reset_quota)
              : null,
          selfRefill: isObjectRecord(selfRefill)
            ? {
                enabled: selfRefill.enabled === true,
                threshold: toQuota(selfRefill.threshold),
                target: toQuota(selfRefill.target),
                monthly_count_limit: toQuota(selfRefill.monthly_count_limit),
                monthly_quota_limit: toQuota(selfRefill.monthly_quota_limit),
              }
            : null,
        },
      ]
    })
    .sort((a, b) => a.group.localeCompare(b.group))
}

export function serializeGroupRefillRules(rules: GroupRefillRule[]): string {
  return JSON.stringify(
    Object.fromEntries(
      rules.map((rule) => [
        rule.group,
        {
          ...(rule.monthlyResetQuota === null
            ? {}
            : { monthly_reset_quota: rule.monthlyResetQuota }),
          ...(rule.selfRefill ? { self_refill: rule.selfRefill } : {}),
        },
      ])
    )
  )
}
