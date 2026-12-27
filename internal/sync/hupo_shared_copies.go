// Hupomnemata fork only (not upstream).

package sync

// A copy names the original whose stored file it shares (note-attachments D3).
// After a restore from a backup a device can send both anew in one request, in
// any order, so the original is stored first and the copy is checked against it.
// An original the server refuses is not stored, and its copy is refused too.

// hupoOriginalsFirst moves the ops of a copy whose original is in the same batch
// behind the others, each group keeping its order.
func hupoOriginalsFirst(r *resolver, ops []Op) []Op {
	var others, copies []Op
	for _, op := range ops {
		if b := r.batchAttachment[op.EntityID]; op.Entity == "attachment" && b != nil && b.file != "" && r.batchAttachment[b.file] != nil {
			copies = append(copies, op)
		} else {
			others = append(others, op)
		}
	}
	return append(others, copies...)
}

// hupoSharedSource is childHome for the original a copy names. When the batch
// writes the original, childHome's answer from before the batch stored it is out
// of date, so look again.
func (r *resolver) hupoSharedSource(id string) (*childState, error) {
	st, err := r.childHome(r.attachments, "attachment", "author_id", id)
	if err != nil || st.found || r.batchAttachment[id] == nil {
		return st, err
	}
	now := &childState{}
	now.found, now.scope, now.task, now.author, err = r.pairHome("attachment", id, "task_id", "author_id")
	return now, err
}
