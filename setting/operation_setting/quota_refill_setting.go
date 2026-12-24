package operation_setting

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	QuotaRefillSettingName = "quota_refill_setting"

	QuotaRefillMonthlyResetEnabledOptionKey = QuotaRefillSettingName + ".monthly_reset_enabled"
	QuotaRefillLastPeriodOptionKey          = QuotaRefillSettingName + ".monthly_reset_last_period"
	QuotaRefillSelfRefillEnabledOptionKey   = QuotaRefillSettingName + ".self_refill_enabled"
	QuotaRefillSelfRefillThresholdOptionKey = QuotaRefillSettingName + ".self_refill_threshold"
	QuotaRefillSelfRefillTargetOptionKey    = QuotaRefillSettingName + ".self_refill_target"
	// QuotaRefillGroupRulesOptionKey stores QuotaRefillSetting.GroupRules.
	QuotaRefillGroupRulesOptionKey = QuotaRefillSettingName + ".group_rules"

	// QuotaRefillPeriodLayout is the calendar-month key written by the monthly
	// reset task, e.g. "2026-09".
	QuotaRefillPeriodLayout = "2006-01"

	maxMonthlyRefillCount = 10000
)

// QuotaRefillSetting configures the monthly quota reset task and the user self
// refill action. All quota values are stored in internal quota units.
type QuotaRefillSetting struct {
	MonthlyResetEnabled    bool   `json:"monthly_reset_enabled"`
	MonthlyResetLastPeriod string `json:"monthly_reset_last_period"` // last completed period, written by the task
	// The SelfRefill fields are the default rule, for groups without their own.
	SelfRefillEnabled   bool `json:"self_refill_enabled"`
	SelfRefillThreshold int  `json:"self_refill_threshold"` // refill is allowed only while quota is below this
	SelfRefillTarget    int  `json:"self_refill_target"`    // quota is set to this value on refill
	// GroupRules is the JSON object of group name to GroupRefillRule. It is kept
	// as text so that an unreadable value is noticed instead of being dropped
	// by the config loader, which would lift the limits of every group.
	GroupRules string `json:"group_rules"`
}

// GroupRefillRule is how the balance of users in one group is refilled, keyed
// by the user's own group (not the token group a request is routed through).
type GroupRefillRule struct {
	// MonthlyResetQuota is the balance the monthly reset sets. Nil leaves the
	// group out of the reset.
	MonthlyResetQuota *int `json:"monthly_reset_quota,omitempty"`
	// SelfRefill replaces the default self refill rule. Nil keeps the default.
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

var quotaRefillSetting = QuotaRefillSetting{}

func init() {
	config.GlobalConfig.Register(QuotaRefillSettingName, &quotaRefillSetting)
}

func GetQuotaRefillSetting() *QuotaRefillSetting {
	return &quotaRefillSetting
}

// ParseGroupRefillRules reads stored group rules. Empty text means no rules.
func ParseGroupRefillRules(raw string) (map[string]GroupRefillRule, error) {
	rules := map[string]GroupRefillRule{}
	if strings.TrimSpace(raw) == "" {
		return rules, nil
	}
	if err := common.UnmarshalJsonStr(raw, &rules); err != nil {
		return nil, err
	}
	return rules, nil
}

// SelfRefillRuleFor returns the self refill rule for users in group: the
// group's own rule when it has one, else the default rule with no monthly
// limits. Unreadable group rules turn refills off.
func SelfRefillRuleFor(group string) SelfRefillRule {
	rules, err := ParseGroupRefillRules(quotaRefillSetting.GroupRules)
	if err != nil {
		return SelfRefillRule{}
	}
	if rule := rules[group].SelfRefill; rule != nil {
		return *rule
	}
	return SelfRefillRule{
		Enabled:   quotaRefillSetting.SelfRefillEnabled,
		Threshold: quotaRefillSetting.SelfRefillThreshold,
		Target:    quotaRefillSetting.SelfRefillTarget,
	}
}

// MonthlyResetGroupQuotas returns the balance the monthly reset sets for each
// group that has one. Unreadable group rules reset no group.
func MonthlyResetGroupQuotas() map[string]int {
	quotas := map[string]int{}
	rules, err := ParseGroupRefillRules(quotaRefillSetting.GroupRules)
	if err != nil {
		return quotas
	}
	for group, rule := range rules {
		if rule.MonthlyResetQuota != nil {
			quotas[group] = *rule.MonthlyResetQuota
		}
	}
	return quotas
}

// ValidateQuotaRefillOption rejects invalid values before they are persisted.
// The generic config loader silently ignores malformed values, which would
// otherwise leave a bad option row in the database that never takes effect.
func ValidateQuotaRefillOption(key, value string) error {
	if !strings.HasPrefix(key, QuotaRefillSettingName+".") {
		return nil
	}
	switch key {
	case QuotaRefillSelfRefillThresholdOptionKey, QuotaRefillSelfRefillTargetOptionKey:
		number, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
		if err != nil || number < 0 || number > int64(common.MaxWalletQuota) {
			return fmt.Errorf("%s must be an integer between 0 and %d", key, common.MaxWalletQuota)
		}
	case QuotaRefillGroupRulesOptionKey:
		return validateGroupRefillRules(value)
	case QuotaRefillLastPeriodOptionKey:
		if value == "" {
			return nil
		}
		if _, err := time.Parse(QuotaRefillPeriodLayout, value); err != nil {
			return fmt.Errorf("%s must be empty or formatted as YYYY-MM", key)
		}
	}
	return nil
}

func validateGroupRefillRules(value string) error {
	rules, err := ParseGroupRefillRules(value)
	if err != nil {
		return common.NewMessage("The group refill rules are not valid JSON")
	}
	for group, rule := range rules {
		if strings.TrimSpace(group) == "" {
			return common.NewMessage("A group refill rule has an empty group name")
		}
		if quota := rule.MonthlyResetQuota; quota != nil && (*quota < 0 || *quota > common.MaxWalletQuota) {
			return common.NewMessage("Group {{group}} has a monthly reset balance out of range", map[string]any{"group": group})
		}
		refill := rule.SelfRefill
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
