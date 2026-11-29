package system_setting

import (
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

type OIDCSettings struct {
	Enabled               bool   `json:"enabled"`
	DisplayName           string `json:"display_name"`
	ClientId              string `json:"client_id"`
	ClientSecret          string `json:"client_secret"`
	WellKnown             string `json:"well_known"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	UserInfoEndpoint      string `json:"user_info_endpoint"`
	// GroupMapping is the JSON of an OIDCGroupMapping; empty leaves user
	// groups to administrators.
	GroupMapping string `json:"group_mapping"`
}

// OIDCGroupMappingOptionKey is the option that stores OIDCSettings.GroupMapping.
const OIDCGroupMappingOptionKey = "oidc.group_mapping"

const maxOIDCGroupMappingRules = 100

// OIDCGroupMapping sets a user's group from a userinfo claim at every sign-in,
// so the identity provider stays the source of truth for the group.
type OIDCGroupMapping struct {
	Enabled bool `json:"enabled"`
	// Claim is the gjson path of the claim in the userinfo response, such as
	// "groups"; its value is a string or an array of strings.
	Claim string `json:"claim"`
	// Rules are tried in order and the first rule whose value the claim holds
	// sets the group, since a user has one group but may be in many provider
	// groups.
	Rules []OIDCGroupRule `json:"rules"`
	// DefaultGroup is set when no rule matches; empty leaves the group as it is.
	DefaultGroup string `json:"default_group"`
	// DenyUnmapped rejects the sign-in when neither a rule nor DefaultGroup
	// sets a group.
	DenyUnmapped bool `json:"deny_unmapped"`
}

type OIDCGroupRule struct {
	Value string `json:"value"`
	Group string `json:"group"`
}

// ParseOIDCGroupMapping reads a stored group mapping. Empty text is a mapping
// that is turned off.
func ParseOIDCGroupMapping(raw string) (*OIDCGroupMapping, error) {
	mapping := &OIDCGroupMapping{}
	if strings.TrimSpace(raw) == "" {
		return mapping, nil
	}
	if err := common.UnmarshalJsonStr(raw, mapping); err != nil {
		return nil, err
	}
	return mapping, nil
}

// ValidateOIDCGroupMappingOption rejects a group mapping that could not take
// effect before it is stored: every group it sets must exist.
func ValidateOIDCGroupMappingOption(key, value string) error {
	if key != OIDCGroupMappingOptionKey {
		return nil
	}
	mapping, err := ParseOIDCGroupMapping(value)
	if err != nil {
		return common.NewMessage("The OIDC group mapping is not valid JSON")
	}
	if !mapping.Enabled {
		return nil
	}
	if strings.TrimSpace(mapping.Claim) == "" {
		return common.NewMessage("Enter the userinfo claim that holds the groups")
	}
	if len(mapping.Rules) > maxOIDCGroupMappingRules {
		return common.NewMessage("The OIDC group mapping can have at most {{count}} rules", map[string]any{"count": maxOIDCGroupMappingRules})
	}
	values := make([]string, 0, len(mapping.Rules))
	for _, rule := range mapping.Rules {
		if rule.Value == "" || rule.Group == "" {
			return common.NewMessage("Each OIDC group rule needs a claim value and a group")
		}
		if slices.Contains(values, rule.Value) {
			return common.NewMessage("The claim value {{value}} is used by more than one OIDC group rule", map[string]any{"value": rule.Value})
		}
		values = append(values, rule.Value)
		if !ratio_setting.ContainsGroupRatio(rule.Group) {
			return common.NewMessage("Group {{group}} does not exist", map[string]any{"group": rule.Group})
		}
	}
	if mapping.DefaultGroup != "" && !ratio_setting.ContainsGroupRatio(mapping.DefaultGroup) {
		return common.NewMessage("Group {{group}} does not exist", map[string]any{"group": mapping.DefaultGroup})
	}
	if len(mapping.Rules) == 0 && mapping.DefaultGroup == "" {
		return common.NewMessage("Add a group rule or a default group")
	}
	return nil
}

// Resolve returns the group for the claim values a provider returned. ok is
// false when nothing sets a group. A rule or default whose group was deleted
// after the mapping was saved is skipped.
func (m *OIDCGroupMapping) Resolve(values []string) (group string, ok bool) {
	for _, rule := range m.Rules {
		if slices.Contains(values, rule.Value) && ratio_setting.ContainsGroupRatio(rule.Group) {
			return rule.Group, true
		}
	}
	if m.DefaultGroup != "" && ratio_setting.ContainsGroupRatio(m.DefaultGroup) {
		return m.DefaultGroup, true
	}
	return "", false
}

// 默认配置
var defaultOIDCSettings = OIDCSettings{}

func init() {
	// 注册到全局配置管理器
	config.GlobalConfig.Register("oidc", &defaultOIDCSettings)
}

func GetOIDCSettings() *OIDCSettings {
	return &defaultOIDCSettings
}

// GetEffectiveDisplayName returns the admin-configured display name, or the
// literal "OIDC" when none has been set. Centralizing this fallback keeps the
// default in one place for both the OAuth provider name and the public
// status payload.
func (s *OIDCSettings) GetEffectiveDisplayName() string {
	if trimmed := strings.TrimSpace(s.DisplayName); trimmed != "" {
		return trimmed
	}
	return "OIDC"
}
