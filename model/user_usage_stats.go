package model

import (
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"

	"github.com/samber/lo"
	"github.com/shopspring/decimal"
)

const (
	maxUsageModelMultipliers     = 20
	maxUsageModelRegexLength     = 128
	maxUsageModelMultiplier      = 1000
	invalidUsageModelMultipliers = "Invalid model multiplier rules"
)

// UsageModelMultiplier scales the quota of matching models in the usage
// statistics. It only affects the reported totals, never logs or billing.
type UsageModelMultiplier struct {
	modelRegex *regexp.Regexp
	multiplier decimal.Decimal
}

// ParseUsageModelMultipliers reads a JSON array of
// {"model_regex": string, "multiplier": number}. An empty string means no rules.
// Matching ignores letter case because MySQL's default collation already merges
// model names that differ only in case when grouping.
func ParseUsageModelMultipliers(raw string) ([]UsageModelMultiplier, error) {
	if raw == "" {
		return nil, nil
	}
	var rules []struct {
		ModelRegex string   `json:"model_regex"`
		Multiplier *float64 `json:"multiplier"`
	}
	if err := common.UnmarshalJsonStr(raw, &rules); err != nil || len(rules) > maxUsageModelMultipliers {
		return nil, common.NewMessage(invalidUsageModelMultipliers)
	}
	multipliers := make([]UsageModelMultiplier, 0, len(rules))
	for i, rule := range rules {
		if strings.TrimSpace(rule.ModelRegex) == "" || len(rule.ModelRegex) > maxUsageModelRegexLength {
			return nil, common.NewMessage(invalidUsageModelMultipliers)
		}
		modelRegex, err := regexp.Compile("(?i)" + rule.ModelRegex)
		if err != nil {
			return nil, common.NewMessage("Invalid model regex in rule {{rule}}: {{regex}}", map[string]any{"rule": i + 1, "regex": rule.ModelRegex})
		}
		if rule.Multiplier == nil || *rule.Multiplier < 0 || *rule.Multiplier > maxUsageModelMultiplier {
			return nil, common.NewMessage("The multiplier in rule {{rule}} must be between 0 and {{max}}", map[string]any{"rule": i + 1, "max": maxUsageModelMultiplier})
		}
		multipliers = append(multipliers, UsageModelMultiplier{modelRegex: modelRegex, multiplier: decimal.NewFromFloat(*rule.Multiplier)})
	}
	return multipliers, nil
}

// UserUsageStat is the aggregated consume usage of one user within a time range.
type UserUsageStat struct {
	UserId           int    `json:"user_id" gorm:"column:user_id"`
	Username         string `json:"username" gorm:"column:username"`
	DisplayName      string `json:"display_name" gorm:"-"`
	RequestCount     int64  `json:"request_count" gorm:"column:request_count"`
	PromptTokens     int64  `json:"prompt_tokens" gorm:"column:prompt_tokens"`
	CompletionTokens int64  `json:"completion_tokens" gorm:"column:completion_tokens"`
	TotalTokens      int64  `json:"total_tokens" gorm:"-"`
	Quota            int64  `json:"quota" gorm:"column:quota"`
}

// GetUserUsageStats sums consume logs per user inside [startTimestamp, endTimestamp]
// (unix seconds, both ends inclusive). A zero bound leaves that side unbounded.
// Usage is keyed by user_id so a renamed user still yields a single row. The
// first multiplier matching a model scales that model's quota; request and token
// counts stay as logged, and each user's quota is rounded once at the end. Only
// LogTypeConsume rows count. The current username and display name come from the
// users table on the main database (the log database may be separate, so no
// JOIN); users that no longer exist keep the username recorded in their logs.
func GetUserUsageStats(startTimestamp int64, endTimestamp int64, multipliers []UsageModelMultiplier) ([]UserUsageStat, error) {
	tx := LOG_DB.Table("logs").
		Select("user_id, model_name, "+
			"MAX(username) AS username, "+
			"COUNT(*) AS request_count, "+
			"COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, "+
			"COALESCE(SUM(completion_tokens), 0) AS completion_tokens, "+
			"COALESCE(SUM(quota), 0) AS quota").
		Where("type = ?", LogTypeConsume)
	if startTimestamp != 0 {
		tx = tx.Where("created_at >= ?", startTimestamp)
	}
	if endTimestamp != 0 {
		tx = tx.Where("created_at <= ?", endTimestamp)
	}

	var modelRows []struct {
		UserUsageStat
		ModelName string `gorm:"column:model_name"`
	}
	if err := tx.Group("user_id, model_name").Order("user_id").Scan(&modelRows).Error; err != nil {
		common.SysError(common.LogText("failed to query user usage stats: %s", err.Error()))
		return nil, common.NewMessage("Failed to query user usage statistics")
	}

	stats := make([]UserUsageStat, 0)
	quotas := make([]decimal.Decimal, 0)
	for _, row := range modelRows {
		if len(stats) == 0 || stats[len(stats)-1].UserId != row.UserId {
			stats = append(stats, UserUsageStat{UserId: row.UserId})
			quotas = append(quotas, decimal.Zero)
		}
		last := len(stats) - 1
		stats[last].Username = max(stats[last].Username, row.Username)
		stats[last].RequestCount += row.RequestCount
		stats[last].PromptTokens += row.PromptTokens
		stats[last].CompletionTokens += row.CompletionTokens
		stats[last].TotalTokens += row.PromptTokens + row.CompletionTokens

		quota := decimal.NewFromInt(row.Quota)
		for _, rule := range multipliers {
			if rule.modelRegex.MatchString(row.ModelName) {
				quota = quota.Mul(rule.multiplier)
				break
			}
		}
		quotas[last] = quotas[last].Add(quota)
	}
	for i := range stats {
		quota, err := common.WalletQuotaFromDecimalStrict(quotas[i])
		if err != nil {
			return nil, common.NewMessage("Failed to query user usage statistics")
		}
		stats[i].Quota = int64(quota)
	}

	userIds := lo.Map(stats, func(stat UserUsageStat, _ int) int { return stat.UserId })
	usersById := make(map[int]User, len(userIds))
	for _, chunk := range lo.Chunk(userIds, 500) {
		var users []User
		if err := DB.Unscoped().Select("id", "username", "display_name").Where("id IN ?", chunk).Find(&users).Error; err != nil {
			common.SysError(common.LogText("failed to query users for usage stats: %s", err.Error()))
			return nil, common.NewMessage("Failed to query user usage statistics")
		}
		for _, user := range users {
			usersById[user.Id] = user
		}
	}
	for i := range stats {
		user, ok := usersById[stats[i].UserId]
		if !ok {
			continue
		}
		stats[i].Username = user.Username
		stats[i].DisplayName = user.DisplayName
	}
	return stats, nil
}
