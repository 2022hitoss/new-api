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

// setSelfRefillConfig sets the global self refill to threshold 10 / target 100
// and the group policies to policies, restoring both after the test.
func setSelfRefillConfig(t *testing.T, policies string) {
	t.Helper()
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "true",
		operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "10",
		operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "100",
		group_policy_setting.PoliciesOptionKey:                    policies,
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
			operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "false",
			operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "0",
			operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "0",
			group_policy_setting.PoliciesOptionKey:                    "",
		}))
	})
}

func setQuotaRefillTestUserQuota(t *testing.T, id, quota int) {
	t.Helper()
	require.NoError(t, DB.Model(&User{}).Where("id = ?", id).Update("quota", quota).Error)
}

func TestSelfRefillUserQuotaUsesGlobalRuleAndRecordsUsage(t *testing.T) {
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
		name     string
		group    string
		quota    int
		policies string
		err      error
	}{
		{name: "balance equals threshold", group: "default", quota: 10, err: ErrSelfRefillNotEligible},
		{name: "balance above threshold", group: "default", quota: 50, err: ErrSelfRefillNotEligible},
		{name: "target not above balance", group: "student", quota: 5, policies: `{"student":{"self_refill":{"enabled":true,"threshold":10,"target":5}}}`, err: ErrSelfRefillNotEligible},
		{name: "group rule turned off", group: "student", quota: 5, policies: `{"student":{"self_refill":{"enabled":false}}}`, err: ErrSelfRefillDisabled},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			truncateTables(t)
			setSelfRefillConfig(t, tc.policies)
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
