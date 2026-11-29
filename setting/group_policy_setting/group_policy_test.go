package group_policy_setting

import (
	"testing"

	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setPolicies(t *testing.T, raw string) {
	t.Helper()
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{PoliciesOptionKey: raw}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{PoliciesOptionKey: ""}))
	})
}

func TestValidateGroupPolicyOption(t *testing.T) {
	for _, tc := range []struct {
		name  string
		value string
		ok    bool
	}{
		{name: "empty", value: "", ok: true},
		{name: "no policies", value: "{}", ok: true},
		{name: "allow and deny", value: `{"undergraduate":{"allowed_models":["gpt-*"],"denied_models":["*-pro"]}}`, ok: true},
		{name: "not json", value: "[", ok: false},
		{name: "array", value: `[{"allowed_models":["gpt-*"]}]`, ok: false},
		{name: "empty group", value: `{" ":{"denied_models":["gpt-*"]}}`, ok: false},
		{name: "blank pattern", value: `{"vip":{"denied_models":["  "]}}`, ok: false},
		{name: "self refill", value: `{"vip":{"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_count_limit":3,"monthly_quota_limit":500}}}`, ok: true},
		{name: "self refill off ignores target", value: `{"vip":{"self_refill":{"enabled":false}}}`, ok: true},
		{name: "self refill target not above threshold", value: `{"vip":{"self_refill":{"enabled":true,"threshold":100,"target":100}}}`, ok: false},
		{name: "self refill negative limit", value: `{"vip":{"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_quota_limit":-1}}}`, ok: false},
		{name: "self refill too many refills", value: `{"vip":{"self_refill":{"enabled":true,"threshold":10,"target":100,"monthly_count_limit":10001}}}`, ok: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateGroupPolicyOption(PoliciesOptionKey, tc.value)
			if tc.ok {
				assert.NoError(t, err)
			} else {
				assert.Error(t, err)
			}
		})
	}
	assert.NoError(t, ValidateGroupPolicyOption("group_policy_setting.other", "["), "other keys are not checked")
}

func TestModelAllowed(t *testing.T) {
	setPolicies(t, `{
		"undergraduate": {"allowed_models": ["gpt-4o*", "deepseek/*", "claude-?-haiku"], "denied_models": ["gpt-4o-realtime*"]},
		"graduate": {"denied_models": ["*opus*", "claude-3-7-sonnet"]}
	}`)
	for _, tc := range []struct {
		group, model string
		allowed      bool
	}{
		{group: "default", model: "claude-opus-4", allowed: true},
		{group: "undergraduate", model: "gpt-4o-mini", allowed: true},
		{group: "undergraduate", model: "GPT-4O", allowed: true},
		{group: "undergraduate", model: "deepseek/deepseek-r1", allowed: true},
		{group: "undergraduate", model: "claude-3-haiku", allowed: true},
		{group: "undergraduate", model: "claude-35-haiku", allowed: false},
		{group: "undergraduate", model: "gpt-4o-realtime-preview", allowed: false},
		{group: "undergraduate", model: "gpt-5", allowed: false},
		{group: "graduate", model: "gpt-5", allowed: true},
		{group: "graduate", model: "claude-opus-4-1", allowed: false},
		{group: "graduate", model: "claude-3-7-sonnet-thinking", allowed: false},
		{group: "graduate", model: "claude-3-7-sonnet@thinking:on", allowed: false},
		{group: "undergraduate", model: "", allowed: true},
	} {
		t.Run(tc.group+"/"+tc.model, func(t *testing.T) {
			allowed, err := ModelAllowed(tc.group, tc.model)
			require.NoError(t, err)
			assert.Equal(t, tc.allowed, allowed)
		})
	}
}

func TestModelAllowedFollowsSavedChanges(t *testing.T) {
	setPolicies(t, `{"vip":{"denied_models":["gpt-5"]}}`)
	allowed, err := ModelAllowed("vip", "gpt-5")
	require.NoError(t, err)
	assert.False(t, allowed)

	setPolicies(t, `{}`)
	allowed, err = ModelAllowed("vip", "gpt-5")
	require.NoError(t, err)
	assert.True(t, allowed)
}

func TestModelAllowedRefusesUnreadablePolicies(t *testing.T) {
	setPolicies(t, `{"vip":`)
	allowed, err := ModelAllowed("default", "gpt-5")
	assert.Error(t, err)
	assert.False(t, allowed)
}

func TestSelfRefillRuleForFallsBackToGlobalSetting(t *testing.T) {
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "true",
		operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "10",
		operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "100",
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
			operation_setting.QuotaRefillSelfRefillEnabledOptionKey:   "false",
			operation_setting.QuotaRefillSelfRefillThresholdOptionKey: "0",
			operation_setting.QuotaRefillSelfRefillTargetOptionKey:    "0",
		}))
	})
	setPolicies(t, `{"vip":{"self_refill":{"enabled":true,"threshold":50,"target":500,"monthly_count_limit":2}},"student":{"denied_models":["gpt-5"]}}`)

	assert.Equal(t, SelfRefillRule{Enabled: true, Threshold: 50, Target: 500, MonthlyCountLimit: 2}, SelfRefillRuleFor("vip"))
	assert.Equal(t, SelfRefillRule{Enabled: true, Threshold: 10, Target: 100}, SelfRefillRuleFor("student"), "a policy without self_refill keeps the global rule")
	assert.Equal(t, SelfRefillRule{Enabled: true, Threshold: 10, Target: 100}, SelfRefillRuleFor("default"))
}
