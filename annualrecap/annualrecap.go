// Package annualrecap serves the 2026 annual recap. It is a temporary,
// self-contained feature: the annual_recap_reports table is built offline, is
// never migrated or written by the gateway, and dropping it turns the feature
// off. See "Annual recap" in DOWNSTREAM.md for how to remove the code.
package annualrecap

import (
	"encoding/json"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

const reportsTable = "annual_recap_reports"

// GetSelf returns the signed-in user's prebuilt recap, or null when the user
// has none or the table does not exist.
func GetSelf(c *gin.Context) {
	if !model.DB.Migrator().HasTable(reportsTable) {
		common.ApiSuccess(c, nil)
		return
	}
	var payloads []string
	err := model.DB.Table(reportsTable).
		Where("user_id = ?", c.GetInt("id")).
		Limit(1).
		Pluck("payload", &payloads).Error
	if err != nil {
		common.SysError(common.LogText("failed to query annual recap: %s", err.Error()))
		common.ApiError(c, common.NewMessage("Failed to load"))
		return
	}
	if len(payloads) == 0 {
		common.ApiSuccess(c, nil)
		return
	}
	var report json.RawMessage
	if err := common.UnmarshalJsonStr(payloads[0], &report); err != nil {
		common.SysError(common.LogText("failed to query annual recap: %s", err.Error()))
		common.ApiError(c, common.NewMessage("Failed to load"))
		return
	}
	common.ApiSuccess(c, report)
}
