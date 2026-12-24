package annualrecap

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func getSelf(t *testing.T, userID int) string {
	t.Helper()
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/user/self/annual-recap?user_id=%d&id=%d", 7, 7), nil)
	c.Set("id", userID)
	GetSelf(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	return recorder.Body.String()
}

// The table is created outside AutoMigrate, so the handler has to cope with it
// being absent. MySQL and PostgreSQL run when their test DSN is set.
func TestGetSelf(t *testing.T) {
	gin.SetMode(gin.TestMode)
	databases := map[string]gorm.Dialector{"sqlite": sqlite.Open(":memory:")}
	if dsn := os.Getenv("ANNUAL_RECAP_TEST_MYSQL_DSN"); dsn != "" {
		databases["mysql"] = mysql.Open(dsn)
	}
	if dsn := os.Getenv("ANNUAL_RECAP_TEST_POSTGRES_DSN"); dsn != "" {
		databases["postgres"] = postgres.Open(dsn)
	}
	for name, dialector := range databases {
		t.Run(name, func(t *testing.T) {
			db, err := gorm.Open(dialector, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(1)
			previous := model.DB
			model.DB = db
			t.Cleanup(func() {
				model.DB = previous
				_ = sqlDB.Close()
			})
			const none = `{"success":true,"message":"","data":null}`

			assert.JSONEq(t, none, getSelf(t, 7), "table missing")

			require.NoError(t, db.Exec("CREATE TABLE annual_recap_reports (user_id bigint PRIMARY KEY, payload text NOT NULL, generated_at bigint NOT NULL)").Error)
			t.Cleanup(func() { db.Exec("DROP TABLE annual_recap_reports") })
			require.NoError(t, db.Exec(`INSERT INTO annual_recap_reports VALUES (7, '{"total_tokens":5000000000}', 1), (8, 'broken', 1)`).Error)

			assert.JSONEq(t, `{"success":true,"message":"","data":{"total_tokens":5000000000}}`, getSelf(t, 7))
			assert.JSONEq(t, none, getSelf(t, 9), "another user's recap must not be returned")
			assert.Contains(t, getSelf(t, 8), `"success":false`)
		})
	}
}
