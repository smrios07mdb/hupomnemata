package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
)

// The version check of an agent token's rewrite of a whole task or project note
// (fork change hupo-note-writes): If-Match, as on a person's PATCH, reaches the
// tools as base_version, and unlike a person an assistant must send it.

// ifMatchVersion is the body version of an If-Match header, "" without one.
func ifMatchVersion(r *http.Request) string {
	v := strings.TrimPrefix(strings.TrimSpace(r.Header.Get("If-Match")), "W/")
	return strings.Trim(v, `"`)
}

const agentNeedsIfMatch = "description replaces the whole note: send If-Match with the body_version you read (the command line does this with ot task note)"

// agentBaseVersion adds base_version to a task or project PATCH that writes
// description. It returns why the request is refused, or "".
func agentBaseVersion(r *http.Request, route string, body map[string]json.RawMessage) string {
	delete(body, "base_version") // the header is the only way to send it here
	v, has := body["description"]
	if !has || string(v) == "null" || (route != agentPatchTask && route != agentPatchProject) {
		return ""
	}
	version := ifMatchVersion(r)
	if version == "" {
		return agentNeedsIfMatch
	}
	body["base_version"] = mustJSON(version)
	return ""
}
