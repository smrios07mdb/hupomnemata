// Hupomnemata fork only (not upstream).

package httpapi

import (
	"net/http"
	"net/url"
	"testing"
)

// hupo/RECOVER.md, "If the backup fails": a helper with the public address, reached through a
// tunnel, gets its backup secrets from a curl sign-in. The api token may not change them and a
// browser on the tunnel is refused. An upstream change to any of this breaks the guide.
func TestHupoRecoverBackupSecretsThroughTunnel(t *testing.T) {
	e, _, _ := backupEnv(t)
	resp, out := e.do("POST", "/api/v1/tokens", map[string]string{"name": "menubar", "scope": "full"})
	e.mustStatus(resp, 201, out)
	bearer := []string{"Authorization", "Bearer " + out["secret"].(string)}

	// From here on the server has a public address that is not the one it is reached at.
	base, _ := url.Parse("https://todo.example.test")
	helper := newEnvWith(t, false, func(s *Server) { s.cfg.BaseURL = base })
	resp, out = helper.do("POST", "/api/v1/auth/login",
		map[string]string{"email": "nobody@example.com", "password": "x"}, "Origin", helper.srv.URL)
	helper.mustStatus(resp, http.StatusForbidden, out)
	if errCode(out) != "bad_origin" {
		t.Fatalf("browser on the tunnel: %v", out)
	}
	// No Origin, as curl sends none: the sign-in gets as far as the password.
	resp, out = helper.do("POST", "/api/v1/auth/login", map[string]string{"email": "nobody@example.com", "password": "x"})
	helper.mustStatus(resp, http.StatusUnauthorized, out)

	// The token reads the settings and may not save them.
	anon := newClientFor(e)
	resp, out = anon.do("GET", "/api/v1/backups/settings", nil, bearer...)
	anon.mustStatus(resp, 200, out)
	body := map[string]any{
		"settings": out["settings"],
		"secrets":  map[string]string{"s3SecretKey": "made-up-key", "passphrase": "made-up passphrase"},
	}
	resp, out = anon.do("PUT", "/api/v1/backups/settings", body, bearer...)
	anon.mustStatus(resp, http.StatusForbidden, out)
	if errCode(out) != "insufficient_scope" {
		t.Fatalf("full token: %v", out)
	}
	// A session without an Origin saves them, sending back what it read.
	resp, out = e.do("PUT", "/api/v1/backups/settings", body)
	e.mustStatus(resp, 200, out)
	if secrets := out["secrets"].(map[string]any); secrets["hasS3SecretKey"] != true || secrets["hasPassphrase"] != true {
		t.Fatalf("secrets not saved: %v", out)
	}
}
