package httpapi

// Hupomnemata only (change hupo-import-everything): which attachment rows have
// no file for the ZIP export to hold.

import opsync "github.com/OpenTodoApp/opentodo/internal/sync"

// hupoNoFile reports a row whose file was never stored. A copy made when a note
// moved shares the original's stored file (note-attachments D3) and may lack
// uploaded_at, when the moving device had not yet received it: such a row's
// file is in the ZIP when the shared one is on the server.
func hupoNoFile(a opsync.Entity) bool {
	return isNullish(a["uploaded_at"]) && idOf(a["file_id"]) == ""
}
