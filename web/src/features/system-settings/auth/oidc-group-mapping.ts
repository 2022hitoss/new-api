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

/** Rule that sets a group when the claim holds `value`. */
export type OIDCGroupRule = {
  value: string
  group: string
}

/**
 * Stored in the `oidc.group_mapping` option. The backend applies it at every
 * OIDC sign-in: rules are tried in order and the first match sets the group.
 */
export type OIDCGroupMapping = {
  enabled: boolean
  claim: string
  rules: OIDCGroupRule[]
  default_group: string
  deny_unmapped: boolean
}

export const OIDC_GROUP_MAPPING_OPTION = 'oidc.group_mapping'

const DEFAULT_CLAIM = 'groups'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads the stored option; an empty or malformed value is a mapping that is off. */
export function parseOIDCGroupMapping(raw: string): OIDCGroupMapping {
  const mapping: OIDCGroupMapping = {
    enabled: false,
    claim: DEFAULT_CLAIM,
    rules: [],
    default_group: '',
    deny_unmapped: false,
  }
  if (!raw.trim()) return mapping
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return mapping
  }
  if (!isRecord(parsed)) return mapping
  mapping.enabled = parsed.enabled === true
  if (typeof parsed.claim === 'string' && parsed.claim) {
    mapping.claim = parsed.claim
  }
  if (Array.isArray(parsed.rules)) {
    mapping.rules = parsed.rules.flatMap((rule) =>
      isRecord(rule) &&
      typeof rule.value === 'string' &&
      typeof rule.group === 'string'
        ? [{ value: rule.value, group: rule.group }]
        : []
    )
  }
  if (typeof parsed.default_group === 'string') {
    mapping.default_group = parsed.default_group
  }
  mapping.deny_unmapped = parsed.deny_unmapped === true
  return mapping
}

export function serializeOIDCGroupMapping(mapping: OIDCGroupMapping): string {
  return JSON.stringify({
    enabled: mapping.enabled,
    claim: mapping.claim.trim(),
    rules: mapping.rules,
    default_group: mapping.default_group,
    deny_unmapped: mapping.deny_unmapped,
  })
}
