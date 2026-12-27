package agenttools

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/OpenTodoApp/opentodo/internal/e2ee"
	"github.com/OpenTodoApp/opentodo/internal/ids"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Note writes that lose nothing (fork change hupo-note-writes): a rewrite of a
// whole task or project note follows update_note's version check, and a block
// added to a project note is a pending append, as on tasks and notes.

// bodyVersionProp is base_version on update_tasks and update_project.
func bodyVersionProp(readWith string) map[string]any {
	return map[string]any{"type": "string", "maxLength": 200, "description": "body_version from " + readWith + "; required with description."}
}

// taskRewrite reads an update's description into patch and returns the version
// it was read at (readRewrite).
func taskRewrite(c Caller, id, prefix string, it args, overlay ChangeSet, patch map[string]json.RawMessage) (string, error) {
	v, has, err := it.contentText(c, "description", false, 20000)
	if err != nil {
		return "", argErr(prefix + err.Error())
	}
	if has {
		patch["description"] = raw(v)
	}
	return readRewrite("task", id, prefix, it, overlay)
}

// readRewrite reads base_version beside a description. It is "" when the call
// leaves the note alone, and when the note was created earlier in this turn: no
// one else can have seen it, and get_note can't read it yet.
func readRewrite(entity, id, prefix string, it args, overlay ChangeSet) (string, error) {
	version, err := it.str("base_version")
	if err != nil {
		return "", argErr(prefix + err.Error())
	}
	version = strings.TrimSpace(version)
	if !it.present("description") {
		if version != "" {
			return "", argErr(prefix + "base_version: only with description")
		}
		return "", nil
	}
	if overlayCreated(overlay, id) {
		return "", nil
	}
	if version == "" {
		read, add := "get_task or get_note (kind task)", "append_to_note"
		if entity == "project" {
			read, add = "get_note (kind project)", "append_description"
		}
		return "", toolErr("invalid_input", fmt.Sprintf("%sdescription replaces the %s's whole note and needs base_version, the body_version %s returned; to add text at the end use %s", prefix, entity, read, add))
	}
	return version, nil
}

// checkRewrites refuses the call when one of the notes changed since the
// version it was read at. Apply checks again inside the transaction.
func (r *Registry) checkRewrites(ctx context.Context, c Caller, entity string, cs ChangeSet) error {
	var of []string
	for _, ch := range cs {
		if ch.bodyVersion != "" {
			of = append(of, ch.EntityID)
		}
	}
	if len(of) == 0 {
		return nil
	}
	infos, err := r.sync.BodyInfosOf(ctx, c.UserID, entity, of)
	if err != nil {
		return err
	}
	for _, ch := range cs {
		current := infos[ch.EntityID].Version
		if current == "" {
			current = opsync.FormatBodyVersion(0, "")
		}
		if ch.bodyVersion != "" && current != ch.bodyVersion {
			return rewriteChanged(entity, ch.EntityID, current)
		}
	}
	return nil
}

// replacedLines empties, in the batch of a rewrite, the lines that waited to be
// merged when it was read: the new text takes their place, and left waiting a
// device would add them after it. The version names those lines, so while it
// still holds they are the ones the writer saw. When it does not, the write's
// own check refuses the batch.
func (r *Registry) replacedLines(ctx context.Context, userID string, ch Change, ts int64, device string) ([]opsync.Op, error) {
	if ch.bodyVersion == "" {
		return nil, nil
	}
	infos, err := r.sync.BodyInfosOf(ctx, userID, ch.Entity, []string{ch.EntityID})
	if err != nil {
		return nil, err
	}
	info := infos[ch.EntityID]
	if info.Version != ch.bodyVersion {
		return nil, nil
	}
	ops := make([]opsync.Op, 0, len(info.Appends))
	for _, a := range info.Appends {
		ops = append(ops, opsync.Op{ID: ids.New(), Entity: ch.Entity, EntityID: ch.EntityID, Field: opsync.AppendPrefix + a.ID, Value: raw(""), TS: ts, Device: device})
	}
	return ops, nil
}

// rewriteChanged is bodyChanged in update_note's words, naming the task or
// project: one call may rewrite several.
func rewriteChanged(entity, id, current string) *ToolError {
	te := bodyChanged(current)
	if entity == "task" || entity == "project" {
		te.Message = strings.Replace(te.Message, "with get_note", "with get_note (kind "+entity+")", 1)
		te.Data["id"], te.Data["kind"] = id, entity
	}
	return te
}

// projectAppendPatch reads append_description into one `appends.<id>` value.
func projectAppendPatch(c Caller, a args, p opsync.Entity) (field, text string, err error) {
	if text, _, err = a.contentText(c, "append_description", true, MaxProjectNote); err != nil {
		return "", "", err
	}
	aid, err := a.str("append_id")
	if err != nil {
		return "", "", err
	}
	if aid != "" && !appendIDRe.MatchString(aid) {
		return "", "", argErr("append_id: 1 to 64 letters, digits, - or _")
	}
	if aid == "" {
		// An envelope is sealed for its field, appends.<append_id>.
		if e2ee.IsEnvelope(text) {
			return "", "", argErr("append_id: required with ciphertext text (seal the text for the field appends.<append_id>)")
		}
		aid = ids.New()
	}
	field = opsync.AppendPrefix + aid
	refuse := func(reason string) error {
		return applyError(&opsync.RejectedError{Op: opsync.Op{Entity: "project", EntityID: p.String("id"), Field: field}, Reason: reason})
	}
	if _, taken := p[field]; taken {
		return "", "", refuse(opsync.ReasonAppendTaken)
	}
	pending := 0
	for f, v := range p {
		if _, ok := opsync.AppendID(f); ok && string(v) != `""` {
			pending++
		}
	}
	if pending >= opsync.MaxPendingAppends {
		return "", "", refuse(opsync.ReasonTooManyAppends)
	}
	return field, text, nil
}

// showPendingAppends puts text no device has merged yet at the end of each
// project's description, so list_projects reads as the note does.
func (r *Registry) showPendingAppends(ctx context.Context, userID string, snap *snapshot) error {
	var infos map[string]opsync.BodyInfo
	for i, p := range snap.projList {
		waiting := false
		for f, v := range p {
			if _, ok := opsync.AppendID(f); ok && string(v) != `""` {
				waiting = true
				break
			}
		}
		if !waiting || e2ee.IsCiphertext(rawStr(p, "description")) {
			continue
		}
		if infos == nil {
			var err error
			if infos, err = r.sync.BodyInfos(ctx, userID, "project", ""); err != nil {
				return err
			}
		}
		id := p.String("id")
		list := infos[id].Appends
		if len(list) == 0 {
			continue
		}
		apps, sealed := r.shownAppends("project", id, list)
		text := opsync.PlainText(rawStr(p, "description"), apps)
		if sealed {
			text = list[0].Text // shown as encrypted, as a sealed description is
		}
		snap.projList[i] = merge(p, map[string]json.RawMessage{"description": raw(text)})
		snap.projects[id] = snap.projList[i]
	}
	return nil
}
