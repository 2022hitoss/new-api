package controller

import (
	"context"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/group_policy_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// GetSelfRefillInfo tells the wallet page whether the current user may refill
// their own balance, to which value, and how much of this month's allowance of
// their group is left.
func GetSelfRefillInfo(c *gin.Context) {
	userId := c.GetInt("id")
	group, err := model.GetUserGroup(userId, false)
	if err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	rule := group_policy_setting.SelfRefillRuleFor(group)
	if !rule.Enabled {
		common.ApiSuccess(c, gin.H{"enabled": false})
		return
	}
	quota, err := model.GetUserQuota(userId, true)
	if err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	usage, err := model.GetSelfRefillUsage(userId, time.Now().Format(operation_setting.QuotaRefillPeriodLayout))
	if err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	_, refillErr := model.SelfRefillBalance(rule, quota, usage)
	common.ApiSuccess(c, gin.H{
		"enabled":             true,
		"threshold":           rule.Threshold,
		"target":              rule.Target,
		"quota":               quota,
		"eligible":            refillErr == nil,
		"limit_reached":       errors.Is(refillErr, model.ErrSelfRefillLimitReached),
		"monthly_count_limit": rule.MonthlyCountLimit,
		"monthly_quota_limit": rule.MonthlyQuotaLimit,
		"claim_count":         usage.ClaimCount,
		"claimed_quota":       usage.ClaimedQuota,
	})
}

// SelfRefill refills the current user's balance under the self refill rule of
// their group.
func SelfRefill(c *gin.Context) {
	userId := c.GetInt("id")
	adjustment, err := model.SelfRefillUserQuota(userId, time.Now().Format(operation_setting.QuotaRefillPeriodLayout))
	if err != nil {
		switch {
		case errors.Is(err, model.ErrSelfRefillDisabled):
			common.ApiErrorT(c, "This feature is not enabled")
		case errors.Is(err, model.ErrSelfRefillNotEligible):
			common.ApiErrorT(c, "Your balance is not below the refill threshold")
		case errors.Is(err, model.ErrSelfRefillLimitReached):
			common.ApiErrorT(c, "You have reached this month's self refill limit")
		default:
			logger.LogError(c.Request.Context(), common.LogText("self refill failed for user %d: %v", userId, err))
			common.ApiErrorT(c, "Operation failed")
		}
		return
	}
	model.RecordLog(userId, model.LogTypeTopup, common.NewMessage("Self refill: {{before}} -> {{after}}", map[string]any{"before": logger.FormatQuota(adjustment.Before), "after": logger.FormatQuota(adjustment.After)}))
	common.ApiSuccess(c, gin.H{
		"before": adjustment.Before,
		"after":  adjustment.After,
		"quota":  adjustment.After,
	})
}

// monthlyQuotaResetHandler resets every enabled user's wallet to the quota
// configured for their group once per calendar month. Enabled() folds the
// "has this month already been processed?" check into scheduling, so the
// runner creates exactly one task row per month (plus retries after failures)
// and enabling the feature mid-month triggers an immediate first run.
type monthlyQuotaResetHandler struct{}

func (monthlyQuotaResetHandler) Type() string { return model.SystemTaskTypeMonthlyQuotaReset }

func (monthlyQuotaResetHandler) Enabled() bool {
	setting := operation_setting.GetQuotaRefillSetting()
	return setting.MonthlyResetEnabled &&
		setting.MonthlyResetGroupQuota.Len() > 0 &&
		setting.MonthlyResetLastPeriod != time.Now().Format(operation_setting.QuotaRefillPeriodLayout)
}

// Interval only paces retries after a failed run; successful runs are gated by
// Enabled(). It also leaves room for SyncOptions to propagate the completed
// period to other master nodes before they re-evaluate Enabled().
func (monthlyQuotaResetHandler) Interval() time.Duration { return 10 * time.Minute }

func (monthlyQuotaResetHandler) NewPayload() any { return nil }

func (monthlyQuotaResetHandler) Run(ctx context.Context, task *model.SystemTask, runnerID string) {
	setting := operation_setting.GetQuotaRefillSetting()
	period := time.Now().Format(operation_setting.QuotaRefillPeriodLayout)
	summary, err := model.ResetGroupQuotas(ctx, setting.MonthlyResetGroupQuota.ReadAll(), period)
	if err != nil {
		finishSystemTaskHandler(task, runnerID, model.SystemTaskStatusFailed, summary, err)
		return
	}
	if err := model.UpdateOption(operation_setting.QuotaRefillLastPeriodOptionKey, period); err != nil {
		finishSystemTaskHandler(task, runnerID, model.SystemTaskStatusFailed, summary, err)
		return
	}
	finishSystemTaskHandler(task, runnerID, model.SystemTaskStatusSucceeded, summary, nil)
}
