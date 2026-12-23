// Hupomnemata fork only (not upstream).

package httpapi

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/backup"
	"github.com/OpenTodoApp/opentodo/internal/config"
	"github.com/OpenTodoApp/opentodo/internal/store/storetest"
	"github.com/OpenTodoApp/opentodo/internal/tenant/services"
)

// hupo/RECOVER.md, "If the backup fails": a helper with the public address, reached through a
// tunnel, gets its backup secrets from a curl sign-in. The api token may not change them and a
// browser on the tunnel is refused. An upstream change to any of this breaks the guide.
func TestHupoRecoverBackupSecretsThroughTunnel(t *testing.T) {
	// The helper: its public address is not the one it is reached at.
	dir := t.TempDir()
	db, err := storetest.OpenDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	base, _ := url.Parse("https://todo.example.test")
	set := testSet(t, config.Config{SessionTTL: time.Hour, BaseURL: base}, db, services.Options{})
	set.Backups = backup.New(db, dir, backup.Options{Version: "test", Log: set.Log})
	srv := httptest.NewServer(New(set, nil))
	t.Cleanup(srv.Close)
	// No cookie jar: with an https address the cookie is Secure, and curl still sends it to
	// 127.0.0.1 where a Go jar may not.
	e := &env{t: t, srv: srv, client: &http.Client{}, db: db}

	// curl sends neither Origin nor Sec-Fetch-Site; the package's test transport would add one.
	curl := func(method, path string, body any, headers ...string) (*http.Response, map[string]any) {
		t.Helper()
		return e.do(method, path, body, append([]string{noFetchMetadata, "1"}, headers...)...)
	}
	cookieOf := func(resp *http.Response) []string {
		t.Helper()
		for _, c := range resp.Cookies() {
			if c.Name == sessionCookie {
				return []string{"Cookie", c.Name + "=" + c.Value}
			}
		}
		t.Fatal("no session cookie")
		return nil
	}

	owner := map[string]string{"email": "owner@example.com", "password": "correct horse battery"}
	resp, out := curl("POST", "/api/v1/auth/register", owner)
	e.mustStatus(resp, 201, out)
	resp, out = curl("POST", "/api/v1/tokens", map[string]string{"name": "menubar", "scope": "full"}, cookieOf(resp)...)
	e.mustStatus(resp, 201, out)
	bearer := []string{"Authorization", "Bearer " + out["secret"].(string)}

	resp, out = e.do("POST", "/api/v1/auth/login", owner, "Origin", srv.URL)
	e.mustStatus(resp, http.StatusForbidden, out)
	if errCode(out) != "bad_origin" {
		t.Fatalf("browser on the tunnel: %v", out)
	}
	resp, out = curl("POST", "/api/v1/auth/login", owner)
	e.mustStatus(resp, 200, out)
	session := cookieOf(resp)

	// The token reads the settings and may not save them.
	resp, out = curl("GET", "/api/v1/backups/settings", nil, bearer...)
	e.mustStatus(resp, 200, out)
	body := map[string]any{
		"settings": out["settings"],
		"secrets":  map[string]string{"s3SecretKey": "made-up-key", "passphrase": "made-up passphrase"},
	}
	resp, out = curl("PUT", "/api/v1/backups/settings", body, bearer...)
	e.mustStatus(resp, http.StatusForbidden, out)
	if errCode(out) != "insufficient_scope" {
		t.Fatalf("full token: %v", out)
	}
	// The curl session saves them, sending back what the token read.
	resp, out = curl("PUT", "/api/v1/backups/settings", body, session...)
	e.mustStatus(resp, 200, out)
	if secrets := out["secrets"].(map[string]any); secrets["hasS3SecretKey"] != true || secrets["hasPassphrase"] != true {
		t.Fatalf("secrets not saved: %v", out)
	}
}
