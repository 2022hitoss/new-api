package oauth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOIDCProvider_GetName(t *testing.T) {
	settings := system_setting.GetOIDCSettings()
	originalDisplayName := settings.DisplayName
	defer func() { settings.DisplayName = originalDisplayName }()

	p := &OIDCProvider{}

	settings.DisplayName = ""
	assert.Equal(t, "OIDC", p.GetName())

	settings.DisplayName = "  Acme SSO  "
	assert.Equal(t, "Acme SSO", p.GetName())
}

func TestOIDCProviderGetUserInfoGroupMapping(t *testing.T) {
	originalRatios := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"graduate":1,"undergraduate":1}`))
	settings := system_setting.GetOIDCSettings()
	originalSettings := *settings
	t.Cleanup(func() {
		*settings = originalSettings
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(originalRatios))
	})

	var userinfo string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "Bearer access-token", r.Header.Get("Authorization"))
		_, _ = w.Write([]byte(userinfo))
	}))
	t.Cleanup(server.Close)
	settings.UserInfoEndpoint = server.URL
	settings.DisplayName = "HACG SSO"

	rules := `"rules":[{"value":"HACG/master_doctor","group":"graduate"},{"value":"HACG/bachlor","group":"undergraduate"}]`
	tests := []struct {
		name      string
		mapping   string
		groups    string
		wantGroup string
		wantError string
	}{
		{name: "mapping off leaves the group", mapping: "", groups: `["HACG/master_doctor"]`},
		{name: "matching rule sets the group", mapping: `{"enabled":true,"claim":"groups",` + rules + `}`, groups: `["HACG/bachlor"]`, wantGroup: "undergraduate"},
		{name: "first rule in order wins", mapping: `{"enabled":true,"claim":"groups",` + rules + `}`, groups: `["HACG/bachlor","HACG/master_doctor"]`, wantGroup: "graduate"},
		{name: "string claim is one value", mapping: `{"enabled":true,"claim":"groups",` + rules + `}`, groups: `"HACG/master_doctor"`, wantGroup: "graduate"},
		{name: "unmatched user gets the default group", mapping: `{"enabled":true,"claim":"groups",` + rules + `,"default_group":"default","deny_unmapped":true}`, groups: `["HACG/staff"]`, wantGroup: "default"},
		{name: "unmatched user keeps the group without deny", mapping: `{"enabled":true,"claim":"groups",` + rules + `}`, groups: `["HACG/staff"]`},
		{name: "unmatched user is rejected", mapping: `{"enabled":true,"claim":"groups",` + rules + `,"deny_unmapped":true}`, groups: `["HACG/staff"]`, wantError: msgGroupDenied},
		{name: "missing claim is unmatched", mapping: `{"enabled":true,"claim":"roles",` + rules + `,"deny_unmapped":true}`, groups: `["HACG/master_doctor"]`, wantError: msgGroupDenied},
		{name: "deleted target group is skipped", mapping: `{"enabled":true,"claim":"groups","rules":[{"value":"HACG/master_doctor","group":"removed"}],"default_group":"default"}`, groups: `["HACG/master_doctor"]`, wantGroup: "default"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			settings.GroupMapping = tt.mapping
			userinfo = `{"sub":"user-1","email":"user@example.com","preferred_username":"user1","groups":` + tt.groups + `}`

			user, err := (&OIDCProvider{}).GetUserInfo(context.Background(), &OAuthToken{AccessToken: "access-token"})
			if tt.wantError != "" {
				var oauthErr *OAuthError
				require.ErrorAs(t, err, &oauthErr)
				assert.Equal(t, tt.wantError, oauthErr.Message.Key)
				assert.Equal(t, map[string]any{"provider": "HACG SSO"}, oauthErr.Message.Params)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, "user-1", user.ProviderUserID)
			assert.Equal(t, tt.wantGroup, user.Group)
		})
	}
}
