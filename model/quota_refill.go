package model

import (
	"context"
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/group_policy_setting"
	"gorm.io/gorm"
)

var (
	ErrSelfRefillNotEligible  = errors.New("self refill not eligible")
	ErrSelfRefillDisabled     = errors.New("self refill disabled")
	ErrSelfRefillLimitReached = errors.New("self refill monthly limit reached")
)

const groupQuotaResetBatchSize = 200

// SelfRefillUsage counts a user's self refills in one calendar month, so the
// group policy can cap them.
type SelfRefillUsage struct {
	Id           int    `json:"id"`
	UserId       int    `json:"user_id" gorm:"not null;uniqueIndex:idx_self_refill_usage_user_period,priority:1"`
	Period       string `json:"period" gorm:"type:varchar(7);not null;uniqueIndex:idx_self_refill_usage_user_period,priority:2"` // YYYY-MM, server time
	ClaimCount   int    `json:"claim_count" gorm:"not null;default:0"`
	ClaimedQuota int    `json:"claimed_quota" gorm:"not null;default:0"` // quota added by refills this period
	UpdatedAt    int64  `json:"updated_at" gorm:"bigint"`
}

// GetSelfRefillUsage returns the user's usage in period; a period without
// refills is a zero usage.
func GetSelfRefillUsage(userID int, period string) (SelfRefillUsage, error) {
	usage := SelfRefillUsage{UserId: userID, Period: period}
	err := DB.Where("user_id = ? AND period = ?", userID, period).Limit(1).Find(&usage).Error
	return usage, err
}

// SelfRefillBalance returns the balance a refill under rule would set, or why
// the refill is not allowed. A monthly quota limit can lower the balance below
// the rule's target.
func SelfRefillBalance(rule group_policy_setting.SelfRefillRule, quota int, usage SelfRefillUsage) (int, error) {
	if !rule.Enabled {
		return 0, ErrSelfRefillDisabled
	}
	if quota >= rule.Threshold || quota >= rule.Target {
		return 0, ErrSelfRefillNotEligible
	}
	if rule.MonthlyCountLimit > 0 && usage.ClaimCount >= rule.MonthlyCountLimit {
		return 0, ErrSelfRefillLimitReached
	}
	if rule.MonthlyQuotaLimit <= 0 {
		return rule.Target, nil
	}
	remaining := rule.MonthlyQuotaLimit - usage.ClaimedQuota
	if remaining <= 0 {
		return 0, ErrSelfRefillLimitReached
	}
	return min(rule.Target, quota+remaining), nil
}

// SelfRefillUserQuota refills the user's wallet under the self refill rule of
// the user's group and records the refill in the usage of period. The rule is
// resolved from the group read under the row lock, and the UPDATE is guarded
// by the balance it observed (SQLite acquires no row lock), so concurrent
// requests cannot refill twice or overrun a monthly limit.
func SelfRefillUserQuota(userID int, period string) (*UserQuotaAdjustment, error) {
	if userID <= 0 || period == "" {
		return nil, ErrInvalidUserQuotaAdjustment
	}

	var adjustment UserQuotaAdjustment
	err := DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).First(&user, userID).Error; err != nil {
			return err
		}
		if user.Status != common.UserStatusEnabled {
			return gorm.ErrRecordNotFound
		}
		usage := SelfRefillUsage{UserId: userID, Period: period}
		if err := tx.Where("user_id = ? AND period = ?", userID, period).Limit(1).Find(&usage).Error; err != nil {
			return err
		}
		after, err := SelfRefillBalance(group_policy_setting.SelfRefillRuleFor(user.Group), user.Quota, usage)
		if err != nil {
			return err
		}
		if after > common.MaxWalletQuota {
			return ErrWalletQuotaLimitExceeded
		}
		result := tx.Model(&User{}).Where("id = ? AND quota = ?", userID, user.Quota).Update("quota", after)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrSelfRefillNotEligible
		}
		added := after - user.Quota
		now := common.GetTimestamp()
		if usage.Id == 0 {
			usage.ClaimCount, usage.ClaimedQuota, usage.UpdatedAt = 1, added, now
			if err := tx.Create(&usage).Error; err != nil {
				return err
			}
		} else if err := tx.Model(&SelfRefillUsage{}).Where("id = ?", usage.Id).Updates(map[string]any{
			"claim_count":   gorm.Expr("claim_count + 1"),
			"claimed_quota": gorm.Expr("claimed_quota + ?", added),
			"updated_at":    now,
		}).Error; err != nil {
			return err
		}
		adjustment = UserQuotaAdjustment{UserID: user.Id, Username: user.Username, Before: user.Quota, After: after}
		return nil
	})
	if err != nil {
		return nil, err
	}

	// Apply only the committed difference, preserving outstanding reservations.
	if err := cacheIncrUserQuota(userID, int64(adjustment.After)-int64(adjustment.Before)); err != nil {
		common.SysError(common.LogText("failed to sync self refill for user %d: %s", userID, err))
	}
	rearmWalletQuotaReminderIfRecovered(userID)
	return &adjustment, nil
}

// GroupQuotaResetSummary is the persisted result of one monthly reset run.
type GroupQuotaResetSummary struct {
	Period           string   `json:"period"`
	Groups           []string `json:"groups"`
	ResetCount       int      `json:"reset_count"`
	SkippedUnchanged int      `json:"skipped_unchanged"`
	FailedCount      int      `json:"failed_count"`
	FailedUserIDs    []int    `json:"failed_user_ids"`
}

// ResetGroupQuotas overrides the wallet of every enabled user in each configured
// group to that group's quota. Per-user failures are recorded in the summary
// and do not stop the pass; a failed batch query or a cancelled context aborts
// the pass and returns the error together with the partial summary.
func ResetGroupQuotas(ctx context.Context, groupQuota map[string]int, period string) (*GroupQuotaResetSummary, error) {
	summary := &GroupQuotaResetSummary{Period: period, Groups: make([]string, 0, len(groupQuota)), FailedUserIDs: []int{}}
	groups := make([]string, 0, len(groupQuota))
	for group := range groupQuota {
		groups = append(groups, group)
	}
	slices.Sort(groups)

	for _, group := range groups {
		quota := groupQuota[group]
		if quota < 0 || quota > common.MaxWalletQuota {
			common.SysError(common.LogText("monthly quota reset skipped group %q: quota %d out of range", group, quota))
			continue
		}
		summary.Groups = append(summary.Groups, group)
		lastID := 0
		for {
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			var userIDs []int
			err := DB.Model(&User{}).
				Where(commonGroupCol+" = ? AND status = ? AND id > ?", group, common.UserStatusEnabled, lastID).
				Order("id").
				Limit(groupQuotaResetBatchSize).
				Pluck("id", &userIDs).Error
			if err != nil {
				return summary, err
			}
			if len(userIDs) == 0 {
				break
			}
			for _, userID := range userIDs {
				lastID = userID
				adjustment, err := AdjustUserQuota(userID, common.RoleRootUser, "override", quota)
				if err != nil {
					summary.FailedCount++
					summary.FailedUserIDs = append(summary.FailedUserIDs, userID)
					common.SysError(common.LogText("monthly quota reset failed for user %d (group %q): %s", userID, group, err))
					continue
				}
				if adjustment.Before == adjustment.After {
					summary.SkippedUnchanged++
					continue
				}
				summary.ResetCount++
				RecordLog(userID, LogTypeSystem, common.NewMessage("Monthly quota reset ({{period}}, group {{group}}): {{before}} -> {{after}}", map[string]any{"period": period, "group": group, "before": logger.FormatQuota(adjustment.Before), "after": logger.FormatQuota(adjustment.After)}))
			}
			if len(userIDs) < groupQuotaResetBatchSize {
				break
			}
		}
	}
	return summary, nil
}
