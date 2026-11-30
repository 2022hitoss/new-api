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
/**
 * Self refill rule of one group, replacing the global setting. Quota values
 * are internal quota units; a zero monthly limit is no limit.
 */
export type SelfRefillRule = {
  enabled: boolean
  threshold: number
  target: number
  monthly_count_limit: number
  monthly_quota_limit: number
}

/** Usage policy for the users of one group. */
export type GroupPolicy = {
  /** When not empty, the only models the group may call. */
  allowed_models: string[]
  /** Never callable, even when an allowed pattern matches. */
  denied_models: string[]
  /** Null keeps the global self refill setting. */
  self_refill: SelfRefillRule | null
}

/** Policy row in the editor; `group` is the key of the stored object. */
export type GroupPolicyEntry = GroupPolicy & { group: string }

export const GROUP_POLICIES_OPTION = 'group_policy_setting.policies'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toPatterns(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is string => typeof item === 'string' && item.trim() !== ''
  )
}

function toQuota(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0
}

function toSelfRefillRule(value: unknown): SelfRefillRule | null {
  if (!isRecord(value)) return null
  return {
    enabled: value.enabled === true,
    threshold: toQuota(value.threshold),
    target: toQuota(value.target),
    monthly_count_limit: toQuota(value.monthly_count_limit),
    monthly_quota_limit: toQuota(value.monthly_quota_limit),
  }
}

/** Reads the stored option; an empty or malformed value has no policies. */
export function parseGroupPolicies(raw: string): GroupPolicyEntry[] {
  if (!raw.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!isRecord(parsed)) return []
  return Object.entries(parsed)
    .flatMap(([group, policy]) =>
      isRecord(policy)
        ? [
            {
              group,
              allowed_models: toPatterns(policy.allowed_models),
              denied_models: toPatterns(policy.denied_models),
              self_refill: toSelfRefillRule(policy.self_refill),
            },
          ]
        : []
    )
    .sort((a, b) => a.group.localeCompare(b.group))
}

export function serializeGroupPolicies(entries: GroupPolicyEntry[]): string {
  const policies: Record<string, Partial<GroupPolicy>> = {}
  for (const entry of [...entries].sort((a, b) =>
    a.group.localeCompare(b.group)
  )) {
    policies[entry.group] = {
      allowed_models: entry.allowed_models,
      denied_models: entry.denied_models,
      ...(entry.self_refill ? { self_refill: entry.self_refill } : {}),
    }
  }
  return JSON.stringify(policies)
}

/** One pattern per line, blank lines and surrounding spaces dropped. */
export function parsePatternLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/**
 * Values of the policy dialog. Self refill quota fields are amounts in the
 * display currency and become quota units on save.
 */
export type GroupPolicyFormValues = {
  group: string
  allowed: string
  denied: string
  /** False keeps the global self refill setting. */
  refillCustom: boolean
  refillEnabled: boolean
  refillThreshold: number
  refillTarget: number
  refillCountLimit: number
  refillQuotaLimit: number
}
