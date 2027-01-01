# Downstream Customizations

This repository is a downstream fork of QuantumNous/new-api.

Local customizations will be documented here.

## CI/CD (2026-09-21)

- `.github/workflows/release.yml` — reduced to Linux amd64/arm64 only; the macOS and Windows release jobs were removed.
- `.github/workflows/docker-build.yml` — publishes to `ghcr.io/<owner>/new-api` instead of Docker Hub; authenticates with the built-in `GITHUB_TOKEN` (no `DOCKERHUB_*` secrets needed).
- Disabled in repository settings (files kept unchanged for easier upstream merges): `electron-build.yml`, `sync-release-to-gitcode.yml`, `docker-image-branch.yml`, and `sync-upstream.yml` (since 2026-11-29, see below).

## Upstream sync (2026-09-21)

> **Disabled since 2026-11-29.** The workflow is turned off in repository
> settings; the file is kept. Its pushes had been rejected since 2026-10 because
> `UPSTREAM_SYNC_PAT` lacked the `workflow` scope, and releases that conflict
> with downstream changes need a manual merge anyway. Upstream releases are now
> merged by hand on a `sync/<tag>` branch (see "Merged upstream v1.0.0-rc.52"),
> still with a merge commit. The rest of this section describes the workflow
> as it worked while enabled.

- `.github/workflows/sync-upstream.yml` — daily (03:17 UTC) check of the latest
  `QuantumNous/new-api` release. When the release commit is not yet an ancestor of
  `main`, it pushes a `sync/<tag>` branch at that commit and opens a PR into `main`,
  then turns on auto-merge.
- Requires the `UPSTREAM_SYNC_PAT` secret (scopes: `repo`, `workflow`). The built-in
  `GITHUB_TOKEN` cannot push upstream changes to `.github/workflows/`, and PRs it
  opens do not trigger `ci.yml`.
- Sync PRs MUST be merged with a merge commit. Squash or rebase drops the upstream
  tag commit from `main`'s history, and the workflow would reopen the PR every day.

## Image builds follow branches, not tags (2026-09-21)

This fork does not maintain its own git tags, so `.github/workflows/docker-build.yml`
is now driven by branches:

- Triggers on every push to `main`, plus `workflow_dispatch` with no inputs — the
  branch is chosen in the "Use workflow from" dropdown. The tag-push trigger and the
  required `tag` input are gone.
- Tags published per build:
  - `main` push → `main`, `main-<YYYYMMDD>-<short sha>`, `latest`
  - other branch → `<branch slug>`, `<branch slug>-<YYYYMMDD>-<short sha>`, no `latest`
  - tag push (kept working, unused today) → `<tag>`, `latest`
- A `prepare` job resolves the image name and tag list once, so both architectures
  agree on the timestamp and the manifest job reuses the same list.

## Build cache scoped per architecture (2026-09-21)

The first real GHCR build failed on amd64 with
`error writing layer blob: not_found` while exporting to the GitHub Actions
cache, after the image itself had already been pushed. Both matrix legs wrote
to the same default `type=gha` scope concurrently and evicted each other's
blobs. `.github/workflows/docker-build.yml` now uses
`scope=<arch>` on both `cache-from` and `cache-to`, plus `ignore-error=true`
so a cache export failure cannot fail a build whose image push succeeded.

## Images pushed by digest (2026-09-21)

Two builds had already produced 25 package versions in GHCR, six of them
single-architecture tags (`main-amd64`, `latest-arm64`, …) that nothing ever
pulls. `.github/workflows/docker-build.yml` now follows the upstream Docker
multi-arch pattern:

- Each architecture pushes by digest only (`push-by-digest=true`, no tags) and
  passes its digest to the manifest job through a build artifact.
- `create_manifests` builds the index once with every tag attached, so the
  registry only ever shows the tags that are meant to be pulled.
- Only the final index is signed. The per-architecture cosign signatures were
  dropped: they signed intermediate manifests nobody references by name and cost
  two extra package versions per build.

This removes the single-arch tags, not the underlying versions — the
per-architecture manifests and the provenance/SBOM attestations stay in the
registry because the index references them. Bounding total growth is the job of
the retention policy, not of this change.

## GHCR retention (2026-09-21)

`.github/workflows/ghcr-retention.yml` prunes the container package weekly
(Sunday 07:23 UTC) and on demand, keeping the 3 most recent
`main-<YYYYMMDD>-<sha>` indexes plus whatever `main` and `latest` point at.

The plan is built from the registry, not from age: every kept index is inspected
with `imagetools inspect --raw`, and its child manifests (per-architecture
images, provenance and SBOM attestations) and cosign signatures are protected
alongside it. Anything outside that set is deleted. The job aborts without
deleting if no index matches the rules or if an index cannot be inspected.

- Requires the `GHCR_CLEANUP_PAT` secret with `read:packages` and
  `delete:packages`; `GITHUB_TOKEN` cannot manage user-owned packages.
- `workflow_dispatch` defaults to `dry_run: true`; the schedule always applies.

## Retention waits for image builds (2026-09-21)

A `guard` job now skips the retention run whenever `docker-build.yml` has a run
that is not `completed`. Between pushing the per-architecture digests and
creating the index, a build's manifests are untagged and referenced by nothing,
which is exactly the delete condition — a retention run landing in that window
would delete the image being built. The weekly schedule also moved to 07:23 UTC,
about four hours after the 03:17 UTC upstream sync check and the build its
auto-merged PR triggers.

## Monthly quota reset & self refill (2026-09-21)

Internal-use wallet features layered on upstream mechanisms (system task
framework, `config.GlobalConfig` settings, `AdjustUserQuota`). All quota values
are stored in internal quota units; the admin UI converts from the site's
display currency.

- **Monthly reset**: every enabled user in a configured group has `quota` set to
  the group's configured balance once per calendar month. Implemented as a
  scheduled system task (`monthly_quota_reset`): `Enabled()` is true only while
  `monthly_reset_last_period != current YYYY-MM`, so exactly one task row is
  created per month (retries every 10 minutes after a failed run) and enabling
  the feature mid-month runs it immediately. Re-enabling within the same month is
  a no-op; clear `quota_refill_setting.monthly_reset_last_period` via
  `PUT /api/option/` to force another run. The month boundary follows the
  server/container time zone — set `TZ` (e.g. `Asia/Shanghai`) in deployment.
- **Self refill**: `GET/POST /api/user/self/refill`. While `quota < threshold`
  the user can set their balance to the configured target (idempotent; checked
  inside the row-locked transaction). Wallet page shows a card when enabled.
- Option keys (`quota_refill_setting.*`): `monthly_reset_enabled`,
  `monthly_reset_group_quota` (JSON group → quota), `monthly_reset_last_period`
  (written by the task), `self_refill_enabled`, `self_refill_threshold`,
  `self_refill_target`.
- New files: `setting/operation_setting/quota_refill_setting.go`,
  `model/quota_refill.go` (+ `_test.go`), `controller/quota_refill.go`,
  `web/src/features/wallet/hooks/use-self-refill.ts`,
  `web/src/features/wallet/components/self-refill-card.tsx`,
  `web/src/features/system-settings/billing/{quota-refill-settings-section,group-quota-visual-editor,group-quota-dialog}.tsx`
  and their `__tests__/`.
- Upstream files touched (append-only, keep small on merges):
  `model/system_task.go` (task type const), `controller/system_task_handlers.go`
  (handler registration), `model/option.go` (`validateOptionValue` hook),
  `router/api-router.go` (2 routes), `i18n/keys.go` + `i18n/locales/*.yaml`
  (1 message key), `web/src/features/system-settings/{types.ts,billing/index.tsx,billing/section-registry.tsx}`,
  `web/src/features/wallet/index.tsx`, `web/src/features/system-info/constants.ts`,
  `web/src/i18n/locales/*.json`.

## Global service_tier rejection (2026-09-21)

Codex CLI Fast mode sends `service_tier: "priority"` (OpenAI treats `fast` and
`priority` as the same tier). Upstream only strips `service_tier` per channel
(`RemoveDisabledFields`, channel setting `allow_service_tier`); it never tells
the client. This fork adds a global request policy that rejects such requests
with HTTP 400 `invalid_request` before a channel is selected, so no retry,
no pre-consume and no channel-health impact.

- **Check point**: top of `relay.PrepareRequestBilling` (`relay/request_billing.go`),
  reached by `controller.Relay` for Chat Completions, Responses, Responses
  compact, Claude Messages and the playground, and by the Responses WebSocket
  runner. The incoming DTO is inspected before any protocol conversion, so
  pass-through mode and Chat→Responses conversion are covered. Claude
  `speed: "fast"` is out of scope.
- **Setting**: `setting/operation_setting/service_tier_policy_setting.go`,
  section `service_tier_policy` with `reject_enabled` (default `false`) and
  `blocked_tiers` (newline separated, case-insensitive, default
  `fast\npriority`). Both keys are request-policy options
  (`model/request_policy.go` allowlist + boolean validation) and are saved
  through `PATCH /api/option/request_policy`.
- **UI**: System settings → Request policies → new "Service tier" sub-page
  (`web/src/features/system-settings/request-policies/service-tier-section.tsx`,
  registered in `section-registry.tsx`, defaults in `defaults.ts`).
- Upstream files touched (append-only): `model/request_policy.go`,
  `relay/request_billing.go`, `web/src/features/system-settings/request-policies/{defaults.ts,section-registry.tsx}`,
  `web/src/i18n/locales/*.json`, plus the corresponding existing test files.

## User usage statistics (2026-09-21)

Admin page that lists every user's consume totals for a time range (default:
the current calendar month in the browser's local time zone) and exports the
table as CSV. Sidebar entry "User Usage Statistics" in the Admin group, route
`/user-usage-stats?startTime=<ms>&endTime=<ms>`.

- **Data source**: the `logs` table on the log database (`LOG_DB`), rows with
  `type = consume` only, grouped by `user_id` so a renamed user still yields
  one row. Sums `quota`, `prompt_tokens`, `completion_tokens`
  and counts requests. It does not depend on the data dashboard
  (`DataExportEnabled` / `quota_data`) and works with ClickHouse log databases
  because every non-aggregated column is in `GROUP BY`.
- **Names** (2026-09-24): after aggregation the current `username` and
  `display_name` are loaded from the main-database `users` table by id (chunks
  of 500, `Unscoped` so soft-deleted users still resolve; no cross-database
  JOIN). Users missing from `users` keep the log's `MAX(username)` and an
  empty display name. The table shows a "Display Name" column, the search box
  matches username or display name, and the CSV has a Display Name column
  after Username.
- **Endpoint**: `GET /api/data/users/usage?start_timestamp=<s>&end_timestamp=<s>`
  (admin only). Bounds are inclusive unix seconds; `0` leaves that side open;
  `end < start` is rejected. Returns `[{user_id, username, display_name, request_count,
  prompt_tokens, completion_tokens, total_tokens, quota}]` sorted by `user_id`.
- **Model multipliers** (2026-12-23): the "Model multipliers" dialog takes up to
  20 ordered rules (model regex + multiplier 0-1000). The first matching rule
  multiplies that model's quota; other models stay at 1x, and request/token
  counts never change. Table and CSV show the adjusted cost. Rules live in page
  state only, are never stored, and do not touch logs or billing. They are sent
  as `model_multipliers=[{"model_regex": string, "multiplier": number}]` (JSON
  in the query string). The query groups by `user_id, model_name` and Go applies
  the rules with `regexp` (RE2, case-insensitive, unanchored), so all log
  databases behave the same; each user's quota is rounded once.
- **CSV** is built in the browser from the currently displayed rows (after
  sorting and username/display-name filtering, all pages): UTF-8 BOM, CRLF, RFC 4180 quoting,
  raw numbers plus a currency-formatted cost column.
- New files: `model/user_usage_stats.go` (+ `_test.go`),
  `controller/user_usage_stats.go`,
  `web/src/routes/_authenticated/user-usage-stats/index.tsx`,
  `web/src/features/user-usage-stats/**` (api, types, `lib/{csv,time-range}.ts`,
  `hooks/use-user-usage-stats.ts`, components, `__tests__/`).
- Upstream files touched (append-only, keep small on merges):
  `router/api-router.go` (1 route), `web/src/hooks/use-sidebar-data.ts`
  (1 icon import + 1 menu item), `web/src/routeTree.gen.ts` (generated),
  `web/src/i18n/locales/*.json` (5 new keys). The page reuses
  `CompactDateTimeRangePicker` from `features/usage-logs` via a cross-feature
  import instead of moving it.

## Custom API key prefix (2026-09-21)

Admins can require every newly generated user API key to carry a fixed
segment: `sk-<prefix>-<48 random chars>` instead of `sk-<48 random chars>`.
System settings → Site & Branding → new "API key format" page.

- **Storage**: the prefix is part of the stored `tokens.key` value
  (`<prefix>-<random>`, fits the existing `varchar(128)` column), so the
  frontend keeps displaying `sk-` + key unchanged, lookups by full key keep
  working, and keys issued under an older prefix stay valid forever. Changing
  the prefix only affects keys generated afterwards. Both `POST /api/token/`
  and the registration default token use `operation_setting.GenerateTokenKey`.
- **Setting**: `setting/operation_setting/token_key_setting.go`, section
  `token_key_setting`, key `custom_prefix` (default empty = legacy shape).
  Validated in `model.validateOptionValue`: letters, digits and underscores
  only, at most 32 characters. Hyphens are rejected on purpose (see below).
  Saved through the generic `PUT /api/option/`.
- **Auth parsing change** (`middleware/auth.go`, `splitTokenChannelHint`):
  upstream split the credential on the first `-` and used the second segment
  as the admin-only channel pin (`sk-<key>-<channel id>`). The parser now takes
  the channel id from the *last* `-` and only when that segment is numeric, so
  `sk-abc`, `sk-abc-12`, `sk-team_1-abc` and `sk-team_1-abc-12` all resolve
  correctly. Behaviour change: a non-numeric trailing segment (`sk-abc-xyz`)
  is now treated as part of the key and yields 401 instead of the previous
  400 "invalid channel id".
- Upstream files touched (append-only, keep small on merges):
  `controller/token.go`, `controller/user.go` (1 line each), `model/option.go`
  (validation hook), `middleware/auth.go` (3 call sites + 1 helper),
  `middleware/auth_test.go` (1 test),
  `web/src/features/system-settings/{types.ts,site/index.tsx,site/section-registry.tsx}`,
  `web/src/i18n/locales/*.json` (8 keys).
- New files: `setting/operation_setting/token_key_setting.go` (+ `_test.go`),
  `web/src/features/system-settings/site/token-key-prefix-section.tsx`
  (+ `__tests__/`).

## Automatic upstream price sync (2026-09-24)

The upstream price sync (Model Pricing → Upstream sync) could only be run by
hand, so models newly served by a channel stayed unpriced until an admin
synced. A scheduled system task (`pricing_auto_sync`) now runs the same fetch
and applies the result.

- **Scope**: only models served by enabled channels (`abilities`, via
  `model.GetEnabledModels`). Models that exist only upstream are never imported.
- **Overwrite**: the chosen upstream price replaces the model's local price,
  including manually set prices, the same way a manual sync replaces it (fields the
  upstream does not provide, e.g. a local cache ratio, are dropped). Plugin
  billing expressions (`billing_setting.plugin_billing_expr`) are kept.
- **Sources** are ordered by priority. For each model, the first source with a
  price wins. The `37.5 / 1` placeholder that unpriced self-use deployments
  expose is skipped, as in the manual diff. Channel sources use their base URL
  and the same endpoint options as the manual dialog. The official preset
  (`-100`) and models.dev preset (`-101`) are supported.
- **Safety**: every change goes through `model.ValidateModelPricing` (invalid
  upstream entries are skipped and listed in the task result) and then
  `model.UpdateModelPricing` with the snapshot version, so a concurrent admin
  edit makes the run fail with a conflict instead of being overwritten. The next
  interval retries. A run where every source fails is marked failed.
- **Result**: each run is one system task row (System info → System tasks). It
  holds per-source status, `updated` (model → source), `invalid`, and
  `unpriced`.
- **Option keys** (`pricing_auto_sync_setting.*`): `enabled` (default
  `false`), `interval_minutes` (default 360, 10–10080), and `sources` (JSON array
  `[{id, endpoint}]`, max 20, unique ids). Values are validated in
  `model.validateOptionValue`.
- **API**: `POST /api/ratio_sync/auto/run` (root) enqueues an immediate run with
  the saved sources, even while the schedule is off. It returns 409 if a run is
  already active.
- **UI**: System settings → Billing → "Automatic Price Sync". It has a switch,
  the interval, an ordered source list (reuses `ChannelSelectorDialog` and
  `AutoGroupOrderItem`), and "Sync now".
- New files: `setting/operation_setting/pricing_auto_sync_setting.go`,
  `controller/pricing_auto_sync.go`,
  `web/src/features/system-settings/billing/pricing-auto-sync-settings-section.tsx`
  and `billing/__tests__/pricing-auto-sync-settings.test.tsx`.
- Upstream files touched: `controller/ratio_sync.go` (the per-upstream fetch
  loop moved into `fetchUpstreamPricing`, which returns results in source order.
  `FetchUpstreamRatios` behaves as before), `controller/ratio_sync_test.go`,
  `controller/system_task_handlers.go`, `model/system_task.go`, `model/option.go`,
  and `router/api-router.go` (1 route each). Also `i18n/keys.go` +
  `i18n/locales/*.yaml` (2 keys), and
  `web/src/features/system-settings/{api.ts,types.ts,billing/index.tsx,billing/section-registry.tsx}`.
  `models/upstream-ratio-sync{,-helpers}.ts(x)` changed because
  `getDefaultEndpointForChannel` moved into the helpers. Plus
  `web/src/features/system-info/constants.ts` and `web/src/i18n/locales/*.json`.

## OIDC group sync (2026-11-29)

The built-in OIDC login sets the user's group from a userinfo claim at every
sign-in, so the identity provider stays the source of truth for the group.
System settings → Authentication → new "OIDC Group Sync" page. Production
signs in through Casdoor, whose userinfo returns `groups` such as
`["HACG/master_doctor"]`.

- **Setting**: option `oidc.group_mapping` (field `GroupMapping` of
  `system_setting.OIDCSettings`), JSON
  `{enabled, claim, rules: [{value, group}], default_group, deny_unmapped}`.
  `claim` is a gjson path; its value is a string or an array of strings.
  Rules are tried in order and the first rule whose value the claim holds sets
  the group. When none matches, `default_group` is set if given. Otherwise
  `deny_unmapped` rejects the sign-in, or the group is left as it is.
  Validated on save in `model.validateOptionValue`: claim required, every group
  must exist in the group ratios, claim values unique, at most 100 rules. A
  rule whose group was deleted later is skipped at sign-in.
- **Flow**: `oauth/oidc.go` reads the group from the userinfo response this
  server fetched with the access token. The ID token is not read, because it
  is not verified. `OAuthUser.Group` carries the result to
  `controller.findOrCreateOAuthUser`:
  - A new user is created in that group, in the same transaction as the binding.
  - An existing user goes through `model.SyncUserGroupFromIdentityProvider`.
    It locks the user row, updates the group only when it changed, then
    refreshes the user cache. The auth version is not bumped, the same as
    subscription group changes.
  - Each applied change writes a `user.group_sync` security audit row.
- **Subscriptions**: while an active subscription with `upgrade_group` holds
  the user, the group is not changed. The provider group is written to those
  subscriptions' `prev_user_group`, so the expiry reverts to it.
- **Limits**: the bind flow and other login methods do not sync. API keys keep
  working with the current group until the user next signs in through OIDC.
  There is no refresh token, so there is no background sync. The custom OAuth
  providers (`GenericOAuthProvider`) do not support this yet.
- Upstream files touched: `oauth/oidc.go` (userinfo now read with
  `common.Unmarshal`), `oauth/types.go`, `controller/oauth.go`,
  `controller/audit.go` (1 template), `model/user.go` (1 function),
  `model/option.go` (validation hook), `setting/system_setting/oidc.go`.
  Tests extend `oauth/oidc_test.go`, `setting/system_setting/oidc_test.go` and
  `model/user_update_test.go`. Frontend:
  `web/src/features/system-settings/{types.ts,auth/index.tsx,auth/section-registry.tsx}`,
  `web/src/features/usage-logs/lib/format.ts` (1 audit label), and
  `web/src/i18n/locales/*.json` (30 keys; the sync re-sorted earlier
  downstream keys into place).
- New files: `web/src/features/system-settings/auth/oidc-group-{mapping.ts,rule-dialog.tsx,sync-section.tsx}`
  and `auth/__tests__/oidc-group-sync-settings.test.tsx`.

## Group model policy (2026-11-29)

Each user group can be limited to some models, or kept off some models, with
wildcards. System settings → Billing → new "Group Policies" page. Model lists
are not filtered: the policy is only enforced when a request is made.

- **Setting**: option `group_policy_setting.policies` (new package
  `setting/group_policy_setting`), a JSON object
  `{"<group>": {"allowed_models": [...], "denied_models": [...]}}`. It is kept
  as a text field because the config loader merges JSON into struct fields
  and would keep the policies of removed groups. Validated on save in
  `model.validateOptionValue`: at most 100 groups, 500 patterns per list and
  200 characters per pattern, no blank names or patterns. Groups are not
  required to exist, so deleting a group ratio does not block later saves.
- **Matching**: the key is the user's own group (`ContextKeyUserGroup`), not the
  token group a request is routed through. Patterns ignore case. `*` matches
  any run of characters, `/` included, and `?` matches one character. The raw
  name, `FormatMatchingModelName` and `RoutingMatchModelName` (`@` modifiers
  and reasoning suffixes removed) are all checked. A deny on any form wins.
  With a non-empty allow list, some form must be listed. A group without a
  policy may call every model. Compiled patterns are cached per stored value,
  so an option synced from another node takes effect on its next request. An
  unreadable stored value refuses every request with HTTP 500 rather than
  letting it through.
- **Enforcement**: `middleware.Distribute()` checks right after the model is
  parsed and before the channel pin branch, so requests pinned to a channel
  (`sk-xxx-<channel id>`, task plugins) are checked too. It returns HTTP 403
  `distributor.group_model_forbidden`, which is not retried and leaves
  channel health untouched. The Responses WebSocket checks every model a
  session sends in `relay.checkResponsesWSModelAccess`. Requests with no
  model, such as task fetches, are not checked.
- Upstream files touched: `middleware/distributor.go` (one check),
  `relay/responses_websocket.go` (one check), `model/option.go` (validation
  hook), `i18n/keys.go` and `i18n/locales/*.yaml` (2 keys each),
  `web/src/features/system-settings/{types.ts,billing/index.tsx,billing/section-registry.tsx}`,
  `web/src/i18n/locales/*.json` (18 keys). Tests extend
  `middleware/distributor_test.go` (`TestDistributeModelAvailability`) and
  `relay/responses_websocket_test.go`.
- New files: `setting/group_policy_setting/group_policy{,_test}.go`,
  `web/src/features/system-settings/billing/group-polic{ies.ts,ies-section.tsx,y-dialog.tsx}`
  and `billing/__tests__/group-policies-settings.test.tsx`.

## Group self refill rules (2026-11-29)

A group policy can carry its own self refill rule with monthly limits,
replacing the global self refill setting ("Quota Refill" page) for that group.
It is edited in the same "Group Policies" dialog.

- **Setting**: `GroupPolicy.SelfRefill` in `group_policy_setting.policies`,
  `{"self_refill": {enabled, threshold, target, monthly_count_limit,
  monthly_quota_limit}}`. Quota values are quota units, and a zero monthly
  limit means no limit. A policy without `self_refill`, or a group without a
  policy, keeps the global setting with no monthly limits.
  `group_policy_setting.SelfRefillRuleFor(group)` resolves the rule. Validated
  on save: quotas within `0..MaxWalletQuota`, at most 10000 refills a month,
  and target above threshold when enabled. Unreadable policies turn refills
  off.
- **Usage table**: new `self_refill_usages(user_id, period, claim_count,
  claimed_quota, updated_at)`, unique on `(user_id, period)`. `period` is the
  server-time calendar month `YYYY-MM`, the same layout as the monthly reset.
  Every self refill is counted, including ones under the global rule, so a
  limit added mid-month sees the month's earlier refills.
- **Flow**: `model.SelfRefillUserQuota(userID, period)` locks the user row,
  resolves the rule from the group read under the lock, and reads the
  month's usage. `model.SelfRefillBalance` then decides. The count limit
  blocks once reached. The quota limit lowers the new balance to
  `min(target, balance + remaining)`, so the refill that reaches it adds only
  the rest. The balance UPDATE stays guarded by the observed balance, and the
  usage row is created or incremented in the same transaction.
  `GET /api/user/self/refill` now also returns `limit_reached`,
  `monthly_count_limit`, `monthly_quota_limit`, `claim_count` and
  `claimed_quota`. A new error, "You have reached this month's self refill
  limit", is returned when a limit is used up. The global
  `self_refill_enabled` switch no longer gates the endpoints by itself, since
  a group rule can enable refills when it is off.
- **Wallet**: the Self Refill card shows this month's refills and the quota
  used against the group's limits. When a limit is used up, it says why
  refilling is blocked. The confirmation names the balance a capped refill
  will actually set.
- Upstream files touched: `model/main.go` (AutoMigrate list),
  `model/task_cas_test.go` (test schema and cleanup),
  `web/src/i18n/locales/*.json` (25 keys). Downstream files changed:
  `model/quota_refill.go`, `controller/quota_refill.go`,
  `setting/group_policy_setting/group_policy.go`, the group policy frontend
  files, `web/src/features/wallet/{components/self-refill-card.tsx,hooks/use-self-refill.ts}`.
  Tests extend `model/quota_refill_test.go`,
  `setting/group_policy_setting/group_policy_test.go`,
  `billing/__tests__/group-policies-settings.test.tsx` and
  `wallet/__tests__/self-refill-card.test.tsx`.
- New file: `web/src/features/system-settings/billing/group-self-refill-fields.tsx`.

## Merged upstream v1.0.0-rc.52 (2026-11-29)

Manual merge of `QuantumNous/new-api` `v1.0.0-rc.52` (313 commits since
`9c293e8c0`). The scheduled `sync-upstream.yml` could not do it: its push is
rejected because the `UPSTREAM_SYNC_PAT` secret lacks the `workflow` scope, and
the release had conflicts that auto-merge cannot resolve anyway.

Upstream changes that affect the downstream features, and how they were adapted:

- **Backend i18n**: web console messages are now English source text
  (`common.NewMessage`, `common.ApiErrorT`, stored log content as
  `[]*common.Message`) translated by the frontend. `i18n/keys.go` keeps only
  messages for AI clients, emails and notifications. The downstream `i18n` keys
  (`user.self_refill_not_eligible`, `pricing_sync.*`) are gone. Self refill,
  monthly reset logs, price auto sync and user usage stats now use English keys
  that exist in all seven `web/src/i18n/locales/*.json` files. Server log lines
  go through `common.LogText`.
- **Prompt sensitive-word check** moved from request policies into a request
  plugin. `PrepareRequestBilling` keeps only the service_tier rejection, and the
  request policy options/UI keep only the `service_tier_policy.*` keys.
- **New contract lists**: a new downstream route or console page must also be
  declared in these places, or the upstream tests fail:
  - `middleware/access_token_routes.go`: personal access token scope, one entry
    per panel route. Added `GET/POST /api/user/self/refill` (`wallet:*`),
    `GET /api/data/users/usage` (`log:read`), and
    `POST /api/ratio_sync/auto/run` (`option:write`).
  - `pkg/jsplugin/host.go` `reservedRouteNamespaces` and `pluginkit/host.go`
    `newAPIReservedKeys`: added `user-usage-stats`.
- **Tooling**: the root module needs Go 1.26 and the frontend typecheck is
  `bun check -b`, which needs bun >= 1.4.4.

## Merged upstream main at b373c5feed4867f920b82c325d2a5cbe8bea603e (2026-12-24)

Manual merge of `QuantumNous/new-api` `main` (75 commits since rc.52's base
`04dfcbb7128982d78b63a2ecb15f6d20c7305f44`; includes `v1.0.0-rc.53` and 32 later commits).

- **Error redaction**: upstream hides network details from API responses. The
  downstream `fetchUpstreamPricing` and the automatic price sync result now go
  through `common.PublicError` / `common.PublicErrorText` as well.
- **Low-balance reminder latch**: upstream reminds once per balance drop and
  re-arms when a credit lifts the balance. `model.SelfRefillUserQuota` now calls
  `rearmWalletQuotaReminderIfRecovered`; the monthly reset gets it through
  `AdjustUserQuota`.
- **Workflows**: `release.yml` takes the upstream changes for Linux and stays
  without macOS/Windows. `docker-build.yml` stays the downstream version: the
  new `plugin-sync.yml` check only gates tag releases here, not image builds
  from `main`.
- **New table** `batch_update_receipts` (AutoMigrate), used by batched accounting
  writes.

## Quota refill settings on one page (2026-12-24)

A group's monthly reset balance ("Quota Refill" page) and its self refill rule
("Group Policies" page) are now one group rule on System settings → Billing →
"Quota Refill". "Group Policies" only holds the model allow and deny lists.
This replaces the setting layout described in "Monthly quota reset & self
refill" and "Group self refill rules"; how resets and refills run is unchanged.

- **Setting**: `quota_refill_setting.group_rules`, a JSON object
  `{"<group>": {"monthly_reset_quota": n, "self_refill": {enabled, threshold,
  target, monthly_count_limit, monthly_quota_limit}}}`. Both parts are optional:
  without `monthly_reset_quota` the group is not reset, and without
  `self_refill` it uses the default rule (`self_refill_*`, no monthly limits).
  It is kept as text, so an unreadable value turns refills and resets off
  instead of lifting the limits. Validated on save. The switches
  `monthly_reset_enabled` and `self_refill_enabled` are unchanged.
- **Removed**: option `quota_refill_setting.monthly_reset_group_quota` and the
  `self_refill` field of `group_policy_setting.policies`. The rule type and
  `SelfRefillRuleFor` moved from `group_policy_setting` to `operation_setting`.
- **Migration**: `model.MigrateGroupRefillRules` runs on the master node at
  startup, before the options load. In one transaction it merges the two old
  settings into `group_rules`, removes them, and drops policies that only held a
  refill rule. It is idempotent, saved `group_rules` win, and an unreadable value
  leaves everything as it was. **Rolling back** to an older image does not
  restore the old settings; restore the two option rows from a backup.
- **UI**: one dialog per group sets the reset balance and the self refill rule
  (default, custom or off). The page saves `group_rules` before
  `monthly_reset_enabled`, because enabling the reset can run it right away. The
  dialog stops its submit event, which otherwise bubbles through the React
  portal and saves the settings page before the rule is in it.
- Upstream files touched: `main.go` (migration call),
  `common/log_text.zh-CN.json` (1 line), `web/src/i18n/locales/*.json`.
- New file: `billing/group-refill-rules.ts`. Renamed:
  `billing/group-quota-dialog.tsx` → `group-refill-rule-dialog.tsx`,
  `billing/group-quota-visual-editor.tsx` → `group-refill-rules-editor.tsx`.

## Annual recap (2026-12-24, temporary)

Year-in-review page for each user: totals, monthly tokens, busiest day, hours,
top models and a New Year wish. It shows tokens and requests, never cost. Meant
to be removed after the New Year.

- **Data**: one table, `annual_recap_reports (user_id, payload, generated_at)`,
  one prebuilt JSON report per user. It merges usage from the previous system
  with new-api logs through 2026-12-23, Beijing time. An offline script builds
  and imports it; a database trigger rejects later writes. The script, its
  inputs and the generated SQL hold user data and must never be committed. The
  gateway only reads the table, which is not in `AutoMigrate`.
- **Endpoint**: `GET /api/user/self/annual-recap` returns the signed-in user's
  report, or `null` when there is none or the table does not exist. Access
  tokens need `usage:read`.
- **UI**: `/annual-recap`, opened from a banner on the dashboard overview. The
  banner only shows for users with a report, so the table is also the switch.
- New files: `annualrecap/`, `web/src/features/annual-recap/`,
  `web/src/routes/_authenticated/annual-recap/index.tsx`.
- Upstream files touched: `router/api-router.go` (import + 1 route),
  `middleware/access_token_routes.go` (1 line), `pkg/jsplugin/host.go` and
  `pluginkit/host.go` (reserved page path), `overview-dashboard.tsx`
  (import + 1 line), `web/src/routeTree.gen.ts` (generated),
  `web/src/i18n/locales/*.json` (25 new keys).
- **Turn off**: drop the table (and the function
  `annual_recap_reports_read_only`); the banner disappears without a deploy.
  **Remove**: revert the pull request.

## Custom message for banned users' API requests (2026-12-28)

Admins can set the text that an API key request of a disabled account receives.
System settings → Security → "Account ban message".

- **Setting**: `user_ban_setting.message` in
  `setting/operation_setting/user_ban_setting.go`, saved through the generic
  `PUT /api/option/`. One text for every user and language; blank keeps the
  built-in translated text. At most 500 characters. Text that
  `common.PublicErrorText` would replace with a network error, such as an
  `IP:port` address, is rejected on save.
- **Response**: `TokenAuth` and `TokenAuthReadOnly` still answer 403. Both now
  always carry the code `user_banned`: `error.code` (was empty) on relay
  routes, and a new top-level `code` on `/api/usage/token` and
  `/api/log/token`. Console login and access token messages are unchanged, and
  so are task plugins that write their own error body (`earlyNativeError`).
- Upstream files touched: `middleware/auth.go` (2 call sites + 1 helper),
  `middleware/auth_test.go` (1 test), `model/option.go` (validation hook),
  `relaykit/types/error.go` (1 constant),
  `web/src/features/system-settings/{types.ts,security/index.tsx,security/section-registry.tsx}`,
  `web/src/i18n/locales/*.json` (4 keys).
- New files: `setting/operation_setting/user_ban_setting.go`,
  `security/user-ban-message-section.tsx` (+ `__tests__/`).

## Merged upstream v1.0.0 (2027-01-01)

Manual merge of `QuantumNous/new-api` `v1.0.0`
(`6c4073c5522ea6324d5933aa2bce558573e1deda`, 75 commits since `b373c5feed4867f920b82c325d2a5cbe8bea603e`).
The 3 commits upstream `main` already had after the tag are not included.

- **Request policy**: upstream reads the saved monitor settings through
  `StoredMonitorSetting` and adds `monitor_setting.channel_recovery_minutes`.
  `model/request_policy.go` keeps the downstream `service_tier_policy.*` keys
  next to them.
- **Dashboard writes use POST**: the console now calls POST aliases instead of
  PATCH/DELETE (`registerDashboardWrite` in `router/api-router.go`), because some
  CDNs block those methods. The downstream service_tier settings tests expect
  `api.post`. Register new downstream PATCH/DELETE panel routes the same way.
- **Batched accounting** no longer uses `batch_update_receipts`. The table is
  not created any more; databases that already have it keep it unused.
- **Locales**: 47 upstream keys and 183 downstream keys, no overlap.
- **CI check name**: upstream split the frontend job into two shards, which report
  as `<name> (1)` and `<name> (2)`. The `main` ruleset requires a check named exactly
  `Frontend typecheck and test`, so the shards are now `Frontend shard` and the
  downstream `frontend-result` job in `ci.yml` reports their combined result under
  the required name. Keep that job when syncing `ci.yml`.
