package system_setting

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOIDCSettings_GetEffectiveDisplayName(t *testing.T) {
	tests := []struct {
		name        string
		displayName string
		want        string
	}{
		{name: "blank falls back to OIDC", displayName: "", want: "OIDC"},
		{name: "custom name is returned verbatim", displayName: "Acme SSO", want: "Acme SSO"},
		{name: "whitespace-only falls back to OIDC", displayName: "   ", want: "OIDC"},
		{name: "surrounding whitespace is trimmed", displayName: "  Acme SSO  ", want: "Acme SSO"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := &OIDCSettings{DisplayName: tt.displayName}
			assert.Equal(t, tt.want, s.GetEffectiveDisplayName())
		})
	}
}

func TestOIDCSettings_DisplayNamePersistenceRoundTrip(t *testing.T) {
	settings := &OIDCSettings{DisplayName: "  Acme SSO  "}
	manager := config.NewConfigManager()
	manager.Register("oidc", settings)

	saved := make(map[string]string)
	require.NoError(t, manager.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	require.Equal(t, "  Acme SSO  ", saved["oidc.display_name"])

	settings.DisplayName = ""
	require.NoError(t, manager.LoadFromDB(saved))
	assert.Equal(t, "  Acme SSO  ", settings.DisplayName)
	assert.Equal(t, "Acme SSO", settings.GetEffectiveDisplayName())
}

func TestValidateOIDCGroupMappingOption(t *testing.T) {
	original := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"graduate":1}`))
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(original)) })

	tests := []struct {
		name    string
		value   string
		wantErr string
	}{
		{name: "empty value turns the mapping off", value: ""},
		{name: "disabled mapping is not checked", value: `{"enabled":false,"rules":[{"value":"a","group":"missing"}]}`},
		{name: "valid mapping", value: `{"enabled":true,"claim":"groups","rules":[{"value":"HACG/master_doctor","group":"graduate"}],"default_group":"default"}`},
		{name: "malformed JSON", value: `{"enabled":`, wantErr: "The OIDC group mapping is not valid JSON"},
		{name: "claim is required", value: `{"enabled":true,"claim":" ","default_group":"default"}`, wantErr: "Enter the userinfo claim that holds the groups"},
		{name: "rule group must exist", value: `{"enabled":true,"claim":"groups","rules":[{"value":"a","group":"missing"}]}`, wantErr: "Group {{group}} does not exist"},
		{name: "default group must exist", value: `{"enabled":true,"claim":"groups","default_group":"missing"}`, wantErr: "Group {{group}} does not exist"},
		{name: "claim values are unique", value: `{"enabled":true,"claim":"groups","rules":[{"value":"a","group":"graduate"},{"value":"a","group":"default"}]}`, wantErr: "The claim value {{value}} is used by more than one OIDC group rule"},
		{name: "rule needs both fields", value: `{"enabled":true,"claim":"groups","rules":[{"value":"","group":"graduate"}]}`, wantErr: "Each OIDC group rule needs a claim value and a group"},
		{name: "something must set a group", value: `{"enabled":true,"claim":"groups","deny_unmapped":true}`, wantErr: "Add a group rule or a default group"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateOIDCGroupMappingOption(OIDCGroupMappingOptionKey, tt.value)
			if tt.wantErr == "" {
				assert.NoError(t, err)
				return
			}
			var message *common.Message
			require.ErrorAs(t, err, &message)
			assert.Equal(t, tt.wantErr, message.Key)
		})
	}
	assert.NoError(t, ValidateOIDCGroupMappingOption("oidc.display_name", "{"), "other OIDC options are not group mappings")
}
