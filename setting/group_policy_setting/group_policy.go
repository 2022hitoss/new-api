package group_policy_setting

import (
	"regexp"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

const (
	SettingName = "group_policy_setting"

	// PoliciesOptionKey stores GroupPolicySetting.Policies.
	PoliciesOptionKey = SettingName + ".policies"

	maxGroupPolicies      = 100
	maxModelPatterns      = 500
	maxModelPatternLength = 200
	maxMonthlyRefillCount = 10000
)

// GroupPolicySetting holds the per-group usage policies, keyed by the user's
// own group (not the token group a request is routed through).
type GroupPolicySetting struct {
	// Policies is the JSON object of group name to GroupPolicy. It is kept as
	// text because the config loader merges JSON into struct fields instead of
	// replacing them, which would keep the policies of removed groups.
	Policies string `json:"policies"`
}

// GroupPolicy restricts which models users in a group may call and how they
// may refill their own balance. Model lists are hidden from nobody: the model
// rules are enforced when a request is made.
type GroupPolicy struct {
	// AllowedModels, when not empty, is the only set of models the group may
	// call. Empty allows every model.
	AllowedModels []string `json:"allowed_models"`
	// DeniedModels are never callable, even when AllowedModels matches.
	DeniedModels []string `json:"denied_models"`
	// SelfRefill replaces the global self refill setting for the group. Nil
	// keeps the global setting.
	SelfRefill *SelfRefillRule `json:"self_refill,omitempty"`
}

// SelfRefillRule is when and how far a user may refill their own balance.
// Quota values are in internal quota units; a zero monthly limit is no limit.
type SelfRefillRule struct {
	Enabled bool `json:"enabled"`
	// Threshold: a refill is allowed only while the balance is below it.
	Threshold int `json:"threshold"`
	// Target is the balance a refill sets.
	Target int `json:"target"`
	// MonthlyCountLimit caps the refills per calendar month.
	MonthlyCountLimit int `json:"monthly_count_limit"`
	// MonthlyQuotaLimit caps the quota added by refills per calendar month.
	// The refill that reaches it adds only the rest.
	MonthlyQuotaLimit int `json:"monthly_quota_limit"`
}

var groupPolicySetting = GroupPolicySetting{}

func init() {
	config.GlobalConfig.Register(SettingName, &groupPolicySetting)
}

// ParseGroupPolicies reads stored policies. Empty text means no policies.
func ParseGroupPolicies(raw string) (map[string]GroupPolicy, error) {
	policies := map[string]GroupPolicy{}
	if strings.TrimSpace(raw) == "" {
		return policies, nil
	}
	if err := common.UnmarshalJsonStr(raw, &policies); err != nil {
		return nil, err
	}
	return policies, nil
}

// ValidateGroupPolicyOption rejects malformed policies before they are saved;
// the config loader would otherwise keep a value that never takes effect.
func ValidateGroupPolicyOption(key, value string) error {
	if key != PoliciesOptionKey {
		return nil
	}
	policies, err := ParseGroupPolicies(value)
	if err != nil {
		return common.NewMessage("The group policies are not valid JSON")
	}
	if len(policies) > maxGroupPolicies {
		return common.NewMessage("At most {{count}} groups can have a policy", map[string]any{"count": maxGroupPolicies})
	}
	for group, policy := range policies {
		if strings.TrimSpace(group) == "" {
			return common.NewMessage("A group policy has an empty group name")
		}
		for _, patterns := range [][]string{policy.AllowedModels, policy.DeniedModels} {
			if len(patterns) > maxModelPatterns {
				return common.NewMessage("Group {{group}} can list at most {{count}} model patterns", map[string]any{"group": group, "count": maxModelPatterns})
			}
			for _, pattern := range patterns {
				if strings.TrimSpace(pattern) == "" || len(pattern) > maxModelPatternLength {
					return common.NewMessage("Group {{group}} has an empty or too long model pattern", map[string]any{"group": group})
				}
			}
		}
		refill := policy.SelfRefill
		if refill == nil {
			continue
		}
		for _, quota := range []int{refill.Threshold, refill.Target, refill.MonthlyQuotaLimit} {
			if quota < 0 || quota > common.MaxWalletQuota {
				return common.NewMessage("Group {{group}} has a self refill quota out of range", map[string]any{"group": group})
			}
		}
		if refill.MonthlyCountLimit < 0 || refill.MonthlyCountLimit > maxMonthlyRefillCount {
			return common.NewMessage("Group {{group}} can allow at most {{count}} self refills a month", map[string]any{"group": group, "count": maxMonthlyRefillCount})
		}
		if refill.Enabled && refill.Target <= refill.Threshold {
			return common.NewMessage("Group {{group}}: the refill target must be greater than the threshold", map[string]any{"group": group})
		}
	}
	return nil
}

// SelfRefillRuleFor returns the self refill rule for users in group: the
// group's own rule when its policy sets one, else the global quota refill
// setting with no monthly limits. Unreadable policies turn refills off.
func SelfRefillRuleFor(group string) SelfRefillRule {
	policies := currentGroupPolicies()
	if policies.err != nil {
		return SelfRefillRule{}
	}
	if rule, ok := policies.selfRefill[group]; ok {
		return rule
	}
	global := operation_setting.GetQuotaRefillSetting()
	return SelfRefillRule{Enabled: global.SelfRefillEnabled, Threshold: global.SelfRefillThreshold, Target: global.SelfRefillTarget}
}

type modelPolicy struct {
	allowed []*regexp.Regexp
	denied  []*regexp.Regexp
}

type compiledGroupPolicies struct {
	raw        string
	groups     map[string]modelPolicy
	selfRefill map[string]SelfRefillRule
	err        error
}

var compiledPolicies atomic.Pointer[compiledGroupPolicies]

// currentGroupPolicies compiles the stored policies once per distinct value,
// so a change saved on another node takes effect when the option syncs.
func currentGroupPolicies() *compiledGroupPolicies {
	raw := groupPolicySetting.Policies
	if current := compiledPolicies.Load(); current != nil && current.raw == raw {
		return current
	}
	next := &compiledGroupPolicies{raw: raw, groups: map[string]modelPolicy{}, selfRefill: map[string]SelfRefillRule{}}
	policies, err := ParseGroupPolicies(raw)
	if err != nil {
		next.err = err
		compiledPolicies.Store(next)
		return next
	}
	for group, policy := range policies {
		next.groups[group] = modelPolicy{
			allowed: compileModelPatterns(policy.AllowedModels),
			denied:  compileModelPatterns(policy.DeniedModels),
		}
		if policy.SelfRefill != nil {
			next.selfRefill[group] = *policy.SelfRefill
		}
	}
	compiledPolicies.Store(next)
	return next
}

// compileModelPatterns turns wildcard patterns into anchored, case-insensitive
// expressions: "*" matches any run of characters (including "/") and "?"
// matches one character; every other character is literal.
func compileModelPatterns(patterns []string) []*regexp.Regexp {
	compiled := make([]*regexp.Regexp, 0, len(patterns))
	for _, pattern := range patterns {
		pattern = strings.TrimSpace(pattern)
		if pattern == "" {
			continue
		}
		var expr strings.Builder
		expr.WriteString("(?is)^")
		for _, r := range pattern {
			switch r {
			case '*':
				expr.WriteString(".*")
			case '?':
				expr.WriteString(".")
			default:
				expr.WriteString(regexp.QuoteMeta(string(r)))
			}
		}
		expr.WriteString("$")
		compiled = append(compiled, regexp.MustCompile(expr.String()))
	}
	return compiled
}

// ModelAllowed reports whether users in group may call modelName. The raw
// name and its wildcard and routing forms (@modifiers and reasoning suffixes
// removed) are all checked: a deny on any form wins, and with an allow list
// any form must be listed. The error is non-nil when the stored policies
// cannot be read; callers must then refuse the request.
func ModelAllowed(group, modelName string) (bool, error) {
	if modelName == "" {
		return true, nil
	}
	policies := currentGroupPolicies()
	if policies.err != nil {
		return false, policies.err
	}
	policy, ok := policies.groups[group]
	if !ok {
		return true, nil
	}
	names := []string{modelName, ratio_setting.FormatMatchingModelName(modelName), ratio_setting.RoutingMatchModelName(modelName)}
	matches := func(patterns []*regexp.Regexp) bool {
		for _, pattern := range patterns {
			for _, name := range names {
				if pattern.MatchString(name) {
					return true
				}
			}
		}
		return false
	}
	if matches(policy.denied) {
		return false, nil
	}
	return len(policy.allowed) == 0 || matches(policy.allowed), nil
}
