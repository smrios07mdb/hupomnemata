// Hupomnemata fork only (not upstream).

package httpapi

import (
	"bytes"
	"database/sql"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/backup"
	"github.com/OpenTodoApp/opentodo/internal/config"
	"github.com/OpenTodoApp/opentodo/internal/ids"
	"github.com/OpenTodoApp/opentodo/internal/store"
	"github.com/OpenTodoApp/opentodo/internal/tenant/services"
)

// reclaimServer is a server on a data directory that a real restore can be applied to.
type reclaimServer struct {
	*env
	dir  string
	bk   *backup.Service
	db   *sql.DB
	stop func()
}

func startReclaimServer(t *testing.T, dir string, client *http.Client) *reclaimServer {
	t.Helper()
	db, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	set := testSet(t, config.Config{SessionTTL: time.Hour, DataDir: dir}, db, services.Options{})
	set.Backups = backup.New(db, dir, backup.Options{Version: "test", Log: set.Log, FreeSpace: func(string) (int64, bool) { return 0, false }})
	set.Backups.SetRestartFunc(func() bool { return true })
	h := New(set, nil)
	srv := httptest.NewServer(h)
	stop := func() { srv.Close(); db.Close() }
	t.Cleanup(stop)
	return &reclaimServer{env: &env{t: t, srv: srv, client: client, db: db, handler: h, sync: set.Sync}, dir: dir, bk: set.Backups, db: db, stop: stop}
}

// reclaimOwner registers the owner and one task, both in every later backup.
func reclaimOwner(t *testing.T) (re *reclaimServer, uid, task string) {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	re = startReclaimServer(t, t.TempDir(), &http.Client{Jar: jar})
	resp, out := re.do("POST", "/api/v1/auth/register", map[string]string{"email": "owner@example.com", "password": "correct horse battery"})
	re.mustStatus(resp, 201, out)
	uid = out["user"].(map[string]any)["id"].(string)
	resp, out = re.do("POST", "/api/v1/tasks", map[string]any{"title": "Receipts"})
	re.mustStatus(resp, 201, out)
	return re, uid, out["id"].(string)
}

// backUp takes a backup and returns a function that goes back to it: a real
// restore through the routes, applied as the next start applies it.
func (re *reclaimServer) backUp() func() *reclaimServer {
	re.t.Helper()
	none := ""
	if _, err := re.bk.SaveSettings(re.t.Context(), backup.DefaultSettings(), backup.SecretUpdate{Passphrase: &none}); err != nil {
		re.t.Fatal(err)
	}
	run, err := re.bk.RunNow(re.t.Context(), backup.KindManual)
	if err != nil || run.Status != backup.StatusSucceeded {
		re.t.Fatalf("backup: %+v %v", run, err)
	}
	return func() *reclaimServer {
		re.t.Helper()
		resp, out := re.do("POST", "/api/v1/backups/restore/prepare", map[string]any{"source": map[string]string{"archive": run.ArchiveName}})
		re.mustStatus(resp, 200, out)
		resp, out = re.do("POST", "/api/v1/backups/restore", map[string]any{"id": out["id"], "confirm": "RESTORE"})
		re.mustStatus(resp, 202, out)
		re.stop()
		if err := backup.ApplyPendingRestore(re.dir, nil, nil); err != nil {
			re.t.Fatal(err)
		}
		return startReclaimServer(re.t, re.dir, re.client)
	}
}

// entry is one attachment as a device holds it.
type entry struct {
	id, task, author, file string
	size                   int
	sha                    string
}

func newEntry(id, task, author string, content []byte) entry {
	return entry{id: id, task: task, author: author, size: len(content), sha: digestOf(content)}
}

// resend pushes an entry as a device re-sends it after a restore: every field
// but uploaded_at, which is the server's word (web/src/lib/sync.ts).
func resend(e *env, device string, a entry) map[string]any {
	e.t.Helper()
	return syncOnce(e, device, 0, entryOps(device, a))
}

// entryOps are the ops of one entry sent again.
func entryOps(device string, a entry) []map[string]any {
	ts := deviceNow()
	fields := map[string]any{
		"task_id": a.task, "author_id": a.author, "comment_id": nil, "name": "scan.pdf", "mime": "application/pdf",
		"size": a.size, "sha256": a.sha, "url": nil, "encrypted": false, "created_at": ts, "deleted_at": nil,
	}
	if a.file != "" {
		fields["file_id"] = a.file
	}
	var ops []map[string]any
	for f, v := range fields {
		ops = append(ops, map[string]any{"id": ids.New(), "entity": "attachment", "entityId": a.id, "field": f, "value": v, "ts": ts, "device": device})
	}
	return ops
}

// attach adds a file the usual way: the entry, then its bytes.
func attach(e *env, id, task, author string, content []byte) {
	e.t.Helper()
	queueRow(e, "laptop", id, task, author, "scan.pdf", "application/pdf", content)
	resp, body := e.raw("PUT", "/api/v1/attachments/"+id+"/content", content)
	if resp.StatusCode != 204 {
		e.t.Fatalf("upload %s: %d %s", id, resp.StatusCode, body)
	}
}

// uploaded reports whether the server says the file of id is stored.
func uploaded(e *env, task, id string) bool {
	e.t.Helper()
	resp, out := e.do("GET", "/api/v1/tasks/"+task+"/attachments", nil)
	e.mustStatus(resp, 200, out)
	for _, a := range out["attachments"].([]any) {
		if m := a.(map[string]any); m["id"] == id {
			return m["uploaded"] == true
		}
	}
	e.t.Fatalf("attachment %s is not listed", id)
	return false
}

func opens(e *env, id string, want []byte) {
	e.t.Helper()
	resp, body := e.raw("GET", "/api/v1/attachments/"+id+"/content", nil)
	if resp.StatusCode != 200 || !bytes.Equal(body, want) {
		e.t.Fatalf("open %s: %d %s", id, resp.StatusCode, body)
	}
}

func stored(t *testing.T, re *reclaimServer, id string) string {
	t.Helper()
	p := re.dir + "/attachments/" + id[:2] + "/" + id
	if _, err := os.Stat(p); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestHupoRestoreClaimsStoredFile(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	goBack := re.backUp()
	content := []byte("%PDF-1.4 made-up receipt")
	attach(re.env, "f1", task, uid, content)
	re = goBack()
	stored(t, re, "f1")

	out := resend(re.env, "laptop", newEntry("f1", task, uid, content))
	// The same exchange tells the device.
	told := false
	for _, o := range out["ops"].([]any) {
		op := o.(map[string]any)
		told = told || (op["entityId"] == "f1" && op["field"] == "uploaded_at" && op["value"] != nil)
	}
	if !told {
		t.Fatalf("no uploaded_at in %v", out["ops"])
	}
	if !uploaded(re.env, task, "f1") {
		t.Fatal("not marked uploaded")
	}
	opens(re.env, "f1", content)
}

// A file added before the backup and uploaded after it: the entry is in the
// restored database, without the mark.
func TestHupoRestoreClaimsFileOfKeptEntry(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	content := []byte("made-up photo bytes")
	a := newEntry("f1", task, uid, content)
	resend(re.env, "laptop", a)
	goBack := re.backUp()
	resp, body := re.raw("PUT", "/api/v1/attachments/f1/content", content)
	if resp.StatusCode != 204 {
		t.Fatalf("upload: %d %s", resp.StatusCode, body)
	}
	re = goBack()
	if uploaded(re.env, task, "f1") {
		t.Fatal("the backup already had the mark")
	}
	resend(re.env, "laptop", a)
	opens(re.env, "f1", content)
}

func TestHupoRestoreLeavesWrongFile(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	goBack := re.backUp()
	content := []byte("made-up bytes of a file")
	attach(re.env, "size", task, uid, content)
	attach(re.env, "hash", task, uid, content)
	re = goBack()

	size := newEntry("size", task, uid, content)
	size.size++
	hash := newEntry("hash", task, uid, bytes.ToUpper(content))
	for _, a := range []entry{size, hash} {
		stored(t, re, a.id)
		resend(re.env, "laptop", a)
		if uploaded(re.env, task, a.id) {
			t.Fatalf("%s: claimed a file that does not match", a.id)
		}
		// Sending bytes does not claim it either, and the device keeps its copy.
		resp, body := re.raw("PUT", "/api/v1/attachments/"+a.id+"/content", content)
		if resp.StatusCode != 400 || uploaded(re.env, task, a.id) {
			t.Fatalf("%s: upload %d %s", a.id, resp.StatusCode, body)
		}
	}
}

func TestHupoRestoreLeavesAnotherAccountsFile(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	_, secret, _ := re.invite(map[string]any{})
	other := newClientFor(re.env)
	resp, out := other.do("POST", "/api/v1/auth/register", map[string]string{"email": "other@example.com", "password": "another long password", "invitation": secret})
	other.mustStatus(resp, 201, out)
	otherID := out["user"].(map[string]any)["id"].(string)
	resp, out = other.do("POST", "/api/v1/tasks", map[string]any{"title": "Mine"})
	other.mustStatus(resp, 201, out)
	otherTask := out["id"].(string)

	content := []byte("the owner's private file")
	// kept: its entry is in the backup. late: added after it.
	kept := newEntry("kept", task, uid, content)
	resend(re.env, "laptop", kept)
	goBack := re.backUp()
	resp, body := re.raw("PUT", "/api/v1/attachments/kept/content", content)
	if resp.StatusCode != 204 {
		t.Fatalf("upload: %d %s", resp.StatusCode, body)
	}
	attach(re.env, "late", task, uid, content)
	re = goBack()
	other = &env{t: t, srv: re.srv, client: other.client, db: re.db}

	// The other account names the owner's files, knowing their size and fingerprint.
	taken := newEntry("kept", otherTask, otherID, content)
	shared := newEntry("copy1", otherTask, otherID, content)
	shared.file = "late"
	sharedKept := newEntry("copy2", otherTask, otherID, content)
	sharedKept.file = "kept"
	for _, a := range []entry{taken, shared, sharedKept} {
		out := resend(other, "other-phone", a)
		if rej, _ := out["rejected"].([]any); len(rej) == 0 {
			t.Fatalf("%s accepted", a.id)
		}
		resp, _ := other.raw("GET", "/api/v1/attachments/"+a.id+"/content", nil)
		if resp.StatusCode != 404 {
			t.Fatalf("%s: other account reads it: %d", a.id, resp.StatusCode)
		}
	}
	// Nor with an original of its own making in the same request, which is refused.
	forged := newEntry("late", task, otherID, content)
	behind := newEntry("copy3", otherTask, otherID, content)
	behind.file = "late"
	out = syncOnce(other, "other-phone", 0, append(entryOps("other-phone", behind), entryOps("other-phone", forged)...))
	if rej, _ := out["rejected"].([]any); len(rej) == 0 || out["applied"] != float64(0) {
		t.Fatalf("forged original: %v", out)
	}
	if uploaded(re.env, task, "kept") {
		t.Fatal("kept was claimed by another account's push")
	}
	// The owner's own re-send still claims.
	resend(re.env, "laptop", kept)
	resend(re.env, "laptop", newEntry("late", task, uid, content))
	opens(re.env, "kept", content)
	opens(re.env, "late", content)
}

func TestHupoRestoreMissingFile(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	goBack := re.backUp()
	content := []byte("made-up file that gets lost")
	attach(re.env, "gone", task, uid, content)
	re = goBack()
	if err := os.Remove(stored(t, re, "gone")); err != nil {
		t.Fatal(err)
	}
	resend(re.env, "laptop", newEntry("gone", task, uid, content))
	if uploaded(re.env, task, "gone") {
		t.Fatal("claimed a file that is not there")
	}
	// The web app reads this 404 to say the file is missing.
	resp, body := re.raw("HEAD", "/api/v1/attachments/gone/content", nil)
	if resp.StatusCode != 404 {
		t.Fatalf("open: %d %s", resp.StatusCode, body)
	}
	// A device that still has the bytes stores them again.
	resp, body = re.raw("PUT", "/api/v1/attachments/gone/content", content)
	if resp.StatusCode != 204 {
		t.Fatalf("upload again: %d %s", resp.StatusCode, body)
	}
	opens(re.env, "gone", content)
}

// A copy shares the original's file (note-attachments D3).
func TestHupoRestoreClaimsSharedFile(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	goBack := re.backUp()
	content := []byte("made-up shared file")
	attach(re.env, "orig", task, uid, content)
	re = goBack()

	resend(re.env, "laptop", newEntry("orig", task, uid, content))
	good := newEntry("copy1", task, uid, content)
	good.file = "orig"
	short := newEntry("copy2", task, uid, content)
	short.file, short.size = "orig", short.size-1
	resend(re.env, "laptop", good)
	resend(re.env, "laptop", short)
	opens(re.env, "copy1", content)
	if uploaded(re.env, task, "copy2") {
		t.Fatal("claimed a copy whose size does not match")
	}
	resp, body := re.raw("PUT", "/api/v1/attachments/copy2/content", nil)
	if resp.StatusCode != 400 {
		t.Fatalf("copy upload: %d %s", resp.StatusCode, body)
	}
}

// A copy and its original, both added after the backup, arrive in one request
// with the copy first, as a device's ids may order them.
func TestHupoRestoreClaimsCopySentBeforeOriginal(t *testing.T) {
	re, uid, task := reclaimOwner(t)
	goBack := re.backUp()
	content := []byte("made-up file of a moved note")
	attach(re.env, "z-orig", task, uid, content)
	re = goBack()

	orig := newEntry("z-orig", task, uid, content)
	copied := newEntry("a-copy", task, uid, content)
	copied.file = "z-orig"
	out := syncOnce(re.env, "laptop", 0, append(entryOps("laptop", copied), entryOps("laptop", orig)...))
	if rej, _ := out["rejected"].([]any); len(rej) > 0 {
		t.Fatalf("rejected %v", rej)
	}
	opens(re.env, "a-copy", content)
	opens(re.env, "z-orig", content)
}
