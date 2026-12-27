// Hupomnemata fork only (not upstream).

package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/OpenTodoApp/opentodo/internal/blobs"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// A restore from a backup brings back a database that does not know about files
// stored after it. Devices send those entries again without uploaded_at, which
// only the server writes, and they no longer hold the bytes. So the server
// claims the stored file itself (OpenSpec `attachments`, "Orphan files are
// swept": the re-sent row claims its file).

// hupoStoredFileMatches reports whether the file a names is on this server with
// the entry's size and SHA-256.
func (s *Server) hupoStoredFileMatches(a opsync.Entity) (bool, error) {
	ok, err := s.blobs.Matches(storedFile(a), blobs.Spec{Size: int64(numberOf(a["size"])), SHA256: idOf(a["sha256"])})
	if errors.Is(err, blobs.ErrNotFound) || errors.Is(err, blobs.ErrBadID) {
		return false, nil
	}
	return ok, err
}

// hupoRefuseOtherFile answers an upload for an entry whose stored file is not
// the one it describes, and reports whether it did. A mismatch keeps the bytes
// queued on the device.
func (s *Server) hupoRefuseOtherFile(w http.ResponseWriter, a opsync.Entity) bool {
	ok, err := s.hupoStoredFileMatches(a)
	switch {
	case err != nil:
		s.internal(w, err)
	case !ok:
		s.writeBlobError(w, blobs.ErrMismatch)
	}
	return err != nil || !ok
}

// hupoClaimFiles marks the caller's entries in ops uploaded when their file is
// already stored. A failure leaves the entry waiting and the sync succeeds.
func (s *Server) hupoClaimFiles(ctx context.Context, uid string, ops []opsync.Op) {
	if s.blobs == nil {
		return
	}
	for _, op := range ops {
		// An entry's creation, first or sent again, carries its fingerprint once.
		if op.Entity != "attachment" || op.Field != "sha256" {
			continue
		}
		if err := s.hupoClaimFile(ctx, uid, op.EntityID); err != nil {
			s.log.Warn("attachments: claim the stored file", "id", op.EntityID, "err", err)
		}
	}
}

// hupoClaimFile claims the file of one entry. Only its author's sync claims it:
// sync refuses an entry that takes another account's id or names a file its
// author cannot see (internal/sync/attachments.go), and the size and
// fingerprint must be the stored bytes'.
func (s *Server) hupoClaimFile(ctx context.Context, uid, id string) error {
	a, err := s.sync.Get(ctx, uid, "attachment", id)
	if err != nil || a == nil || idOf(a["author_id"]) != uid || !isNullish(a["url"]) || !isNullish(a["uploaded_at"]) {
		return err
	}
	ok, err := s.hupoStoredFileMatches(a)
	if err != nil || !ok {
		return err
	}
	return s.markUploaded(ctx, uid, id)
}
