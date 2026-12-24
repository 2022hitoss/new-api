package model

import (
	"context"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/group_policy_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func createQuotaRefillTestUser(t *testing.T, username, group string, status, quota int) *User {
	t.Helper()
	user := &User{Username: username, Password: "test-password", AffCode: "aff-" + username, Group: group, Status: status, Role: common.RoleCommonUser, Quota: quota}
	require.NoError(t, DB.Create(user).Error)
	return user
}

func quotaRefillTestUserQuota(t *testing.T, id int) int {
	t.Helper()
	var user User
	require.NoError(t, DB.First(&user, id).Error)
	return user.Quota
}

// setSelfRefillConfig sets the default self refill to threshold 10 / target 100
// and the group refill rules to rules, restoring both after the test.
func setSelfRefillConfig(t *testing.T, rules string) {
	t.Helper()
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "true",
		operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "10",
		operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "100",
		operation_setting.QuotaRefillGroupRulesOptionKey:          rules,
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
			operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "false",
			operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "0",
			operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "0",
			operation_setting.QuotaRefillGroupRulesOptionKey:          "",
		}))
	})
}

func setQuotaRefillTestUserQuota(t *testing.T, id, quota int) {
	t.Helper()
	require.NoError(t, DB.Model(&User{}).Where("id = ?", id).Update("quota", quota).Error)
}

func TestSelfRefillUserQuotaUsesDefaultRuleAndRecordsUsage(t *testing.T) {
	truncateTables(t)
	setSelfRefillConfig(t, "")
	user := createQuotaRefillTestUser(t, "refill-eligible", "default", common.UserStatusEnabled, 5)
	previousThreshold := common.QuotaRemindThreshold
	common.QuotaRemindThreshold = 50
	t.Cleanup(func() {
		common.QuotaRemindThreshold = previousThreshold
		_ = ClearWalletQuotaReminder(user.Id)
	})
	reminded, err := ClaimWalletQuotaReminder(user.Id, true)
	require.NoError(t, err)
	require.True(t, reminded)

	adjustment, err := SelfRefillUserQuota(user.Id, "2026-11")

	require.NoError(t, err)
	assert.Equal(t, 5, adjustment.Before)
	assert.Equal(t, 100, adjustment.After)
	assert.Equal(t, 100, quotaRefillTestUserQuota(t, user.Id))
	usage, err := GetSelfRefillUsage(user.Id, "2026-11")
	require.NoError(t, err)
	assert.Equal(t, 1, usage.ClaimCount)
	assert.Equal(t, 95, usage.ClaimedQuota)
	reminded, err = ClaimWalletQuotaReminder(user.Id, true)
	require.NoError(t, err)
	assert.True(t, reminded, "a refill above the reminder threshold must allow the next low-balance reminder")
}

func TestSelfRefillUserQuotaRejectsWhenNotEligible(t *testing.T) {
	cases := []struct {
		name  string
		group string
		quota int
		rules string
		err   error
	}{
		{name: "balance equals threshold", group: "default", quota: 10, err: ErrSelfRefillNotEligible},
		{name: "balance above threshold", group: "default", quota: 50, err: ErrSelfRefillNotEligible},
		{name: "target not above balance", group: "student", quota: 5, rules: `{"student":{"self_refill":{"enabled":true,"threshold":10,"target":5}}}`, err: ErrSelfRefillNotEligible},
		{name: "group rule turned off", group: "student", quota: 5, rules: `{"student":{"self_refill":{"enabled":false}}}`, err: ErrSelfRefillDisabled},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			truncateTables(t)
			setSelfRefillConfig(t, tc.rules)
			user := createQuotaRefillTestUser(t, "refill-"+tc.name, tc.group, common.UserStatusEnabled, tc.quota)

			adjustment, err := SelfRefillUserQuota(user.Id, "2026-11")

			require.ErrorIs(t, err, tc.err)
			assert.Nil(t, adjustment)
			assert.Equal(t, tc.quota, quotaRefillTestUserQuota(t, user.Id))
		})
	}
}

func TestSelfRefillUserQuotaSecondCallIsRejected(t *testing.T) {
	truncateTables(t)
	setSelfRefillConfig(t, "")
	user := createQuotaRefillTestUser(t, "refill-twice", "default", common.UserStatusEnabled, 5)

	_, err := SelfRefillUserQuota(user.Id, "2026-11")
	require.NoError(t, err)
	_, err = SelfRefillUserQuota(user.Id, "2026-11")

	require.ErrorIs(t, err, ErrSelfRefillNotEligible)
	assert.Equal(t, 100, quotaRefillTestUserQuota(t, user.Id))
}

func TestSelfRefillUserQuotaRejectsDisabledUser(t *testing.T) {
	truncateTables(t)
	setSelfRefillConfig(t, "")
	user := createQuotaRefillTestUser(t, "refill-disabled", "default", common.UserStatusDisabled, 5)

	_, err := SelfRefillUserQuota(user.Id, "2026-11")

	require.Error(t, err)
	assert.NotErrorIs(t, err, ErrSelfRefillNotEligible)
	assert.Equal(t, 5, quotaRefillTestUserQuota(t, user.Id))
}

func TestSelfRefillUserQuotaAppliesGroupMonthlyCountLimit(t *testing.T) {
	truncateTables(t)
	setSelfRefillConfig(t, `{"student":{"self_refill":{"enabled":true,"threshold":50,"target":80,"monthly_count_limit":2}}}`)
	user := createQuotaRefillTestUser(t, "refill-count", "student", common.UserStatusEnabled, 40)

	for range 2 {
		adjustment, err := SelfRefillUserQuota(user.Id, "2026-11")
		require.NoError(t, err)
		assert.Equal(t, 80, adjustment.After)
		setQuotaRefillTestUserQuota(t, user.Id, 0)
	}
	_, err := SelfRefillUserQuota(user.Id, "2026-11")
	require.ErrorIs(t, err, ErrSelfRefillLimitReached)
	assert.Equal(t, 0, quotaRefillTestUserQuota(t, user.Id))

	_, err = SelfRefillUserQuota(user.Id, "2026-12")
	require.NoError(t, err, "a new month starts a new allowance")
	assert.Equal(t, 80, quotaRefillTestUserQuota(t, user.Id))
}

func TestSelfRefillUserQuotaStopsAtGroupMonthlyQuotaLimit(t *testing.T) {
	truncateTables(t)
	setSelfRefillConfig(t, `{"student":{"self_refill":{"enabled":true,"threshold":50,"target":100,"monthly_quota_limit":120}}}`)
	user := createQuotaRefillTestUser(t, "refill-quota", "student", common.UserStatusEnabled, 0)

	adjustment, err := SelfRefillUserQuota(user.Id, "2026-11")
	require.NoError(t, err)
	assert.Equal(t, 100, adjustment.After)
	setQuotaRefillTestUserQuota(t, user.Id, 0)

	adjustment, err = SelfRefillUserQuota(user.Id, "2026-11")
	require.NoError(t, err)
	assert.Equal(t, 20, adjustment.After, "the last refill adds only what is left of the monthly quota")

	_, err = SelfRefillUserQuota(user.Id, "2026-11")
	require.ErrorIs(t, err, ErrSelfRefillLimitReached)
	usage, err := GetSelfRefillUsage(user.Id, "2026-11")
	require.NoError(t, err)
	assert.Equal(t, 2, usage.ClaimCount)
	assert.Equal(t, 120, usage.ClaimedQuota)
}

func TestResetGroupQuotasOverridesOnlyConfiguredEnabledUsers(t *testing.T) {
	truncateTables(t)
	defaultLow := createQuotaRefillTestUser(t, "default-low", "default", common.UserStatusEnabled, 5)
	vipHigh := createQuotaRefillTestUser(t, "vip-high", "vip", common.UserStatusEnabled, 999)
	defaultDisabled := createQuotaRefillTestUser(t, "default-disabled", "default", common.UserStatusDisabled, 5)
	otherGroup := createQuotaRefillTestUser(t, "other-group", "other", common.UserStatusEnabled, 5)
	defaultAtTarget := createQuotaRefillTestUser(t, "default-at-target", "default", common.UserStatusEnabled, 100)

	summary, err := ResetGroupQuotas(context.Background(), map[string]int{"vip": 200, "default": 100}, "2026-09")

	require.NoError(t, err)
	assert.Equal(t, "2026-09", summary.Period)
	assert.Equal(t, []string{"default", "vip"}, summary.Groups)
	assert.Equal(t, 2, summary.ResetCount)
	assert.Equal(t, 1, summary.SkippedUnchanged)
	assert.Equal(t, 0, summary.FailedCount)
	assert.Empty(t, summary.FailedUserIDs)

	assert.Equal(t, 100, quotaRefillTestUserQuota(t, defaultLow.Id))
	assert.Equal(t, 200, quotaRefillTestUserQuota(t, vipHigh.Id))
	assert.Equal(t, 5, quotaRefillTestUserQuota(t, defaultDisabled.Id))
	assert.Equal(t, 5, quotaRefillTestUserQuota(t, otherGroup.Id))
	assert.Equal(t, 100, quotaRefillTestUserQuota(t, defaultAtTarget.Id))

	var logCount int64
	require.NoError(t, DB.Model(&Log{}).Where("type = ? AND user_id IN ?", LogTypeSystem, []int{defaultLow.Id, vipHigh.Id}).Count(&logCount).Error)
	assert.Equal(t, int64(2), logCount)
	require.NoError(t, DB.Model(&Log{}).Where("type = ? AND user_id = ?", LogTypeSystem, defaultAtTarget.Id).Count(&logCount).Error)
	assert.Equal(t, int64(0), logCount)
}

func TestResetGroupQuotasStopsOnCancelledContext(t *testing.T) {
	truncateTables(t)
	user := createQuotaRefillTestUser(t, "cancelled", "default", common.UserStatusEnabled, 5)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	summary, err := ResetGroupQuotas(ctx, map[string]int{"default": 100}, "2026-09")

	require.ErrorIs(t, err, context.Canceled)
	assert.Equal(t, 0, summary.ResetCount)
	assert.Equal(t, 5, quotaRefillTestUserQuota(t, user.Id))
}

func TestGroupRefillRulesResolvePerGroup(t *testing.T) {
	setSelfRefillConfig(t, `{"vip":{"monthly_reset_quota":200,"self_refill":{"enabled":true,"threshold":50,"target":500,"monthly_count_limit":2}},"student":{"monthly_reset_quota":0}}`)
	defaultRule := operation_setting.SelfRefillRule{Enabled: true, Threshold: 10, Target: 100}

	assert.Equal(t, operation_setting.SelfRefillRule{Enabled: true, Threshold: 50, Target: 500, MonthlyCountLimit: 2}, operation_setting.SelfRefillRuleFor("vip"))
	assert.Equal(t, defaultRule, operation_setting.SelfRefillRuleFor("student"), "a rule without self_refill keeps the default")
	assert.Equal(t, defaultRule, operation_setting.SelfRefillRuleFor("default"))
	assert.Equal(t, map[string]int{"vip": 200, "student": 0}, operation_setting.MonthlyResetGroupQuotas(), "a zero balance is a balance")

	setSelfRefillConfig(t, `{"vip":`)
	assert.False(t, operation_setting.SelfRefillRuleFor("default").Enabled, "unreadable rules must not lift the limits")
	assert.Empty(t, operation_setting.MonthlyResetGroupQuotas())
}

func TestValidateGroupRefillRulesOption(t *testing.T) {
	for _, tc := range []struct {
		name  string
		value string
		ok    bool
	}{
		{name: "empty", value: "", ok: true},
		{name: "reset and self refill", value: `{"vip":{"monthly_reset_quota":0,"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_count_limit":3,"monthly_quota_limit":500}}}`, ok: true},
		{name: "self refill off ignores target", value: `{"vip":{"self_refill":{"enabled":false}}}`, ok: true},
		{name: "not json", value: "["},
		{name: "empty group", value: `{" ":{"monthly_reset_quota":1}}`},
		{name: "negative reset balance", value: `{"vip":{"monthly_reset_quota":-1}}`},
		{name: "reset balance above the wallet limit", value: `{"vip":{"monthly_reset_quota":9007199254740992}}`},
		{name: "target not above threshold", value: `{"vip":{"self_refill":{"enabled":true,"threshold":100,"target":100}}}`},
		{name: "negative quota limit", value: `{"vip":{"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_quota_limit":-1}}}`},
		{name: "too many refills", value: `{"vip":{"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_count_limit":10001}}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := validateOptionValue(operation_setting.QuotaRefillGroupRulesOptionKey, tc.value)
			if tc.ok {
				assert.NoError(t, err)
			} else {
				assert.Error(t, err)
			}
		})
	}
}

func TestMigrateGroupRefillRules(t *testing.T) {
	const rulesKey = operation_setting.QuotaRefillGroupRulesOptionKey
	const policiesKey = group_policy_setting.PoliciesOptionKey
	const refill = `{"enabled":true,"threshold":10,"target":100,"monthly_count_limit":3,"monthly_quota_limit":0}`
	for _, tc := range []struct {
		name    string
		options map[string]string
		want    map[string]string
		fails   bool
	}{
		{
			name: "merges both settings and keeps the model policies",
			options: map[string]string{
				legacyMonthlyResetGroupQuotaKey: `{"vip":200,"default":0}`,
				policiesKey:                     `{"vip":{"allowed_models":["gpt-*"],"denied_models":[],"self_refill":` + refill + `},"student":{"allowed_models":[],"denied_models":[],"self_refill":` + refill + `},"guest":{"allowed_models":[],"denied_models":["*opus*"]}}`,
			},
			want: map[string]string{
				rulesKey:    `{"vip":{"monthly_reset_quota":200,"self_refill":` + refill + `},"default":{"monthly_reset_quota":0},"student":{"self_refill":` + refill + `}}`,
				policiesKey: `{"vip":{"allowed_models":["gpt-*"],"denied_models":[]},"guest":{"allowed_models":[],"denied_models":["*opus*"]}}`,
			},
		},
		{
			name:    "saved rules win",
			options: map[string]string{legacyMonthlyResetGroupQuotaKey: `{"vip":200}`, rulesKey: `{"vip":{"monthly_reset_quota":300}}`},
			want:    map[string]string{rulesKey: `{"vip":{"monthly_reset_quota":300}}`},
		},
		{
			name:    "model policies alone are left as they are",
			options: map[string]string{policiesKey: `{"guest":{"denied_models":["*opus*"]}}`},
			want:    map[string]string{policiesKey: `{"guest":{"denied_models":["*opus*"]}}`},
		},
		{
			name:    "an unreadable value changes nothing",
			options: map[string]string{legacyMonthlyResetGroupQuotaKey: `{"vip":200}`, policiesKey: `{"vip":`},
			want:    map[string]string{legacyMonthlyResetGroupQuotaKey: `{"vip":200}`, policiesKey: `{"vip":`},
			fails:   true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := useFrontendOptionMigrationDB(t)
			require.NoError(t, db.AutoMigrate(&SystemTask{}))
			for key, value := range tc.options {
				require.NoError(t, db.Create(&Option{Key: key, Value: value}).Error)
			}

			for range 2 { // a second start changes nothing
				err := MigrateGroupRefillRules()
				if tc.fails {
					require.Error(t, err)
				} else {
					require.NoError(t, err)
				}
				var options []Option
				require.NoError(t, db.Find(&options).Error)
				require.Len(t, options, len(tc.want))
				for _, option := range options {
					if tc.fails {
						assert.Equal(t, tc.want[option.Key], option.Value)
					} else {
						assert.JSONEq(t, tc.want[option.Key], option.Value)
					}
				}
			}
		})
	}
}
