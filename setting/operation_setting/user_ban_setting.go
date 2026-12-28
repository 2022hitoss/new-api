package operation_setting

import (
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	UserBanSettingName = "user_ban_setting"

	UserBanMessageOptionKey = UserBanSettingName + ".message"

	userBanMessageMaxLength = 500
)

// UserBanSetting controls what API key requests of a disabled account receive.
type UserBanSetting struct {
	// Message replaces the built-in, translated text for every reader. Blank
	// keeps the built-in text.
	Message string `json:"message"`
}

var userBanSetting = UserBanSetting{}

func init() {
	config.GlobalConfig.Register(UserBanSettingName, &userBanSetting)
}

// UserBanMessage returns the configured text, or "" when the built-in text
// applies. Settings are written under the option map lock.
func UserBanMessage() string {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	return strings.TrimSpace(userBanSetting.Message)
}

// ValidateUserBanOption rejects a message that is too long, or that
// common.PublicErrorText would replace with a network error on its way out.
func ValidateUserBanOption(key, value string) error {
	if key != UserBanMessageOptionKey {
		return nil
	}
	if utf8.RuneCountInString(value) > userBanMessageMaxLength {
		return common.NewMessage("Must be at most {{count}} characters", map[string]any{"count": userBanMessageMaxLength})
	}
	if common.PublicErrorText(value) != value {
		return common.NewMessage("The message looks like a network error and would be hidden from users. Remove IP:port addresses and connection error text.")
	}
	return nil
}
