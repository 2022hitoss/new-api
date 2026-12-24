package model

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func seedUsageLog(t *testing.T, log Log) {
	t.Helper()
	require.NoError(t, LOG_DB.Create(&log).Error)
}

func seedUsageUser(t *testing.T, id int, username string, displayName string) {
	t.Helper()
	require.NoError(t, DB.Create(&User{Id: id, Username: username, DisplayName: displayName, AffCode: username}).Error)
}

func TestGetUserUsageStatsAggregatesPerUser(t *testing.T) {
	truncateTables(t)
	seedUsageUser(t, 1, "alice", "Alice Liddell")
	seedUsageUser(t, 2, "bob", "")
	seedUsageLog(t, Log{UserId: 1, Username: "alice", Type: LogTypeConsume, CreatedAt: 1000, Quota: 100, PromptTokens: 10, CompletionTokens: 5})
	seedUsageLog(t, Log{UserId: 1, Username: "alice", Type: LogTypeConsume, CreatedAt: 1500, Quota: 50, PromptTokens: 20, CompletionTokens: 5})
	seedUsageLog(t, Log{UserId: 2, Username: "bob", Type: LogTypeConsume, CreatedAt: 1200, Quota: 300, PromptTokens: 7, CompletionTokens: 3})

	stats, err := GetUserUsageStats(1000, 2000, nil)
	require.NoError(t, err)
	require.Len(t, stats, 2)

	assert.Equal(t, UserUsageStat{UserId: 1, Username: "alice", DisplayName: "Alice Liddell", RequestCount: 2, PromptTokens: 30, CompletionTokens: 10, TotalTokens: 40, Quota: 150}, stats[0])
	assert.Equal(t, UserUsageStat{UserId: 2, Username: "bob", RequestCount: 1, PromptTokens: 7, CompletionTokens: 3, TotalTokens: 10, Quota: 300}, stats[1])
}

func TestGetUserUsageStatsCountsOnlyConsumeLogs(t *testing.T) {
	truncateTables(t)
	seedUsageLog(t, Log{UserId: 1, Username: "alice", Type: LogTypeConsume, CreatedAt: 1000, Quota: 100, PromptTokens: 10, CompletionTokens: 5})
	for _, logType := range []int{LogTypeTopup, LogTypeManage, LogTypeSystem, LogTypeError, LogTypeRefund, LogTypeLogin} {
		seedUsageLog(t, Log{UserId: 1, Username: "alice", Type: logType, CreatedAt: 1100, Quota: 999, PromptTokens: 99, CompletionTokens: 99})
	}

	stats, err := GetUserUsageStats(1000, 2000, nil)
	require.NoError(t, err)
	require.Len(t, stats, 1)
	assert.Equal(t, int64(1), stats[0].RequestCount)
	assert.Equal(t, int64(100), stats[0].Quota)
	assert.Equal(t, int64(15), stats[0].TotalTokens)
}

func TestGetUserUsageStatsTimeRangeIsInclusiveAndZeroMeansUnbounded(t *testing.T) {
	truncateTables(t)
	for _, createdAt := range []int64{999, 1000, 2000, 2001} {
		seedUsageLog(t, Log{UserId: 1, Username: "alice", Type: LogTypeConsume, CreatedAt: createdAt, Quota: 1})
	}

	tests := []struct {
		name  string
		start int64
		end   int64
		count int64
	}{
		{name: "inclusive bounds", start: 1000, end: 2000, count: 2},
		{name: "open end", start: 2000, end: 0, count: 2},
		{name: "open start", start: 0, end: 1000, count: 2},
		{name: "unbounded", start: 0, end: 0, count: 4},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			stats, err := GetUserUsageStats(tc.start, tc.end, nil)
			require.NoError(t, err)
			require.Len(t, stats, 1)
			assert.Equal(t, tc.count, stats[0].RequestCount)
		})
	}
}

func TestGetUserUsageStatsReturnsEmptySliceWithoutRows(t *testing.T) {
	truncateTables(t)

	stats, err := GetUserUsageStats(1000, 2000, nil)
	require.NoError(t, err)
	assert.NotNil(t, stats)
	assert.Empty(t, stats)
}

func TestGetUserUsageStatsReportsCurrentUsernameAndDisplayName(t *testing.T) {
	truncateTables(t)
	seedUsageUser(t, 1, "alice", "Alice Liddell")
	seedUsageLog(t, Log{UserId: 1, Username: "old-name", Type: LogTypeConsume, CreatedAt: 1000, Quota: 10})
	seedUsageLog(t, Log{UserId: 1, Username: "zz-older-name", Type: LogTypeConsume, CreatedAt: 1100, Quota: 20})

	stats, err := GetUserUsageStats(1000, 2000, nil)
	require.NoError(t, err)
	require.Len(t, stats, 1)
	assert.Equal(t, 1, stats[0].UserId)
	assert.Equal(t, "alice", stats[0].Username)
	assert.Equal(t, "Alice Liddell", stats[0].DisplayName)
	assert.Equal(t, int64(30), stats[0].Quota)
	assert.Equal(t, int64(2), stats[0].RequestCount)
}

func TestGetUserUsageStatsKeepsLogUsernameForMissingOrDeletedUsers(t *testing.T) {
	truncateTables(t)
	seedUsageUser(t, 2, "carol", "Carol")
	require.NoError(t, DB.Delete(&User{}, 2).Error)
	seedUsageLog(t, Log{UserId: 1, Username: "ghost", Type: LogTypeConsume, CreatedAt: 1000, Quota: 10})
	seedUsageLog(t, Log{UserId: 2, Username: "carol-old", Type: LogTypeConsume, CreatedAt: 1000, Quota: 10})

	stats, err := GetUserUsageStats(1000, 2000, nil)
	require.NoError(t, err)
	require.Len(t, stats, 2)
	assert.Equal(t, "ghost", stats[0].Username)
	assert.Empty(t, stats[0].DisplayName)
	assert.Equal(t, "carol", stats[1].Username)
	assert.Equal(t, "Carol", stats[1].DisplayName)
}

func TestGetUserUsageStatsAppliesModelMultipliers(t *testing.T) {
	truncateTables(t)
	for _, log := range []Log{
		{UserId: 1, Username: "alice", ModelName: "gpt-5", Quota: 101, PromptTokens: 10, CompletionTokens: 5},
		{UserId: 1, Username: "alice", ModelName: "gpt-5-mini", Quota: 101, PromptTokens: 1, CompletionTokens: 1},
		{UserId: 1, Username: "alice", ModelName: "claude-opus", Quota: 100},
		{UserId: 1, Username: "alice", ModelName: "gemini-pro", Quota: 7},
		{UserId: 2, Username: "bob", ModelName: "gemini-pro", Quota: 9},
	} {
		log.Type = LogTypeConsume
		log.CreatedAt = 1000
		seedUsageLog(t, log)
	}

	tests := []struct {
		name  string
		rules string
		alice int64
		bob   int64
	}{
		{name: "no rules", rules: "", alice: 309, bob: 9},
		{name: "several rules, unmatched models unchanged", rules: `[{"model_regex":"^gpt-","multiplier":2},{"model_regex":"claude","multiplier":0.5}]`, alice: 461, bob: 9},
		{name: "first matching rule wins", rules: `[{"model_regex":"^gpt-5$","multiplier":3},{"model_regex":"^gpt-","multiplier":2}]`, alice: 612, bob: 9},
		{name: "rounds once per user", rules: `[{"model_regex":"^gpt-","multiplier":0.5}]`, alice: 208, bob: 9},
		{name: "zero excludes the cost", rules: `[{"model_regex":"gemini|claude","multiplier":0}]`, alice: 202, bob: 0},
		{name: "ignores letter case", rules: `[{"model_regex":"none|GEMINI","multiplier":10}]`, alice: 372, bob: 90},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			multipliers, err := ParseUsageModelMultipliers(tc.rules)
			require.NoError(t, err)
			stats, err := GetUserUsageStats(1000, 2000, multipliers)
			require.NoError(t, err)
			require.Len(t, stats, 2)
			assert.Equal(t, UserUsageStat{UserId: 1, Username: "alice", RequestCount: 4, PromptTokens: 11, CompletionTokens: 6, TotalTokens: 17, Quota: tc.alice}, stats[0])
			assert.Equal(t, tc.bob, stats[1].Quota)
		})
	}

	var logged int64
	require.NoError(t, LOG_DB.Model(&Log{}).Select("SUM(quota)").Scan(&logged).Error)
	assert.Equal(t, int64(318), logged)
}

func TestParseUsageModelMultipliersRejectsInvalidRules(t *testing.T) {
	tests := []struct {
		name  string
		rules string
		want  string
	}{
		{name: "malformed JSON", rules: `[`, want: "Invalid model multiplier rules"},
		{name: "blank regex", rules: `[{"model_regex":" ","multiplier":2}]`, want: "Invalid model multiplier rules"},
		{name: "too many rules", rules: "[" + strings.Repeat(`{"model_regex":"a","multiplier":1},`, 20) + `{"model_regex":"a","multiplier":1}]`, want: "Invalid model multiplier rules"},
		{name: "invalid regex names the rule", rules: `[{"model_regex":"a","multiplier":1},{"model_regex":"gpt(","multiplier":2}]`, want: "Invalid model regex in rule 2: gpt("},
		{name: "missing multiplier", rules: `[{"model_regex":"a"}]`, want: "The multiplier in rule 1 must be between 0 and 1000"},
		{name: "negative multiplier", rules: `[{"model_regex":"a","multiplier":-1}]`, want: "The multiplier in rule 1 must be between 0 and 1000"},
		{name: "oversized multiplier", rules: `[{"model_regex":"a","multiplier":1001}]`, want: "The multiplier in rule 1 must be between 0 and 1000"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ParseUsageModelMultipliers(tc.rules)
			assert.ErrorContains(t, err, tc.want)
		})
	}
}
