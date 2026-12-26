package sync

// Hupomnemata only (change hupo-site-block-groups): what a block group may
// hold, for its REST routes and the importer. The Mac refuses a whole set over
// one group outside these limits (menubar/src-tauri/src/blocker.rs), so both
// check the same ones. Each check answers the value as it is stored, or why it
// is refused.

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// MaxBlockGroups is the number of live groups an account may have.
const MaxBlockGroups = 50

const (
	maxBlockGroupName    = 80
	maxBlockGroupDomains = 200
	maxBlockGroupMinutes = 1440
	maxBlockGroupID      = 64
)

// BlockGroupWindowEmpty refuses a schedule that starts when it ends.
const BlockGroupWindowEmpty = "scheduleFrom and scheduleTo must differ (a start after the end runs past midnight)"

// CheckBlockGroupID says why the Mac would refuse a group's id, or "". The
// server makes its own ids; only an import brings others.
func CheckBlockGroupID(id string) string {
	ok := len(id) >= 1 && len(id) <= maxBlockGroupID
	for i := 0; i < len(id); i++ {
		c := id[i]
		ok = ok && (c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-')
	}
	if !ok {
		return fmt.Sprintf("id must be 1 to %d letters, digits and hyphens", maxBlockGroupID)
	}
	return ""
}

// CheckBlockGroupName trims a name and refuses an empty or too long one.
func CheckBlockGroupName(raw json.RawMessage) (json.RawMessage, string) {
	var v string
	if json.Unmarshal(raw, &v) != nil {
		return nil, "name must be a string"
	}
	v = strings.TrimSpace(v)
	if v == "" || utf8.RuneCountInString(v) > maxBlockGroupName {
		return nil, fmt.Sprintf("name must be 1 to %d characters", maxBlockGroupName)
	}
	return json.RawMessage(QuoteJSON(v)), ""
}

// validBlockDomain is the menu bar shell's valid_domain (menubar/src-tauri/src/blocker.rs):
// 1 to 253 of a-z, 0-9, '.', '-', at least one dot, no "..", not starting or
// ending with '.' or '-'.
func validBlockDomain(d string) bool {
	if len(d) < 1 || len(d) > 253 || !strings.Contains(d, ".") || strings.Contains(d, "..") {
		return false
	}
	for i := 0; i < len(d); i++ {
		c := d[i]
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '.' && c != '-' {
			return false
		}
	}
	first, last := d[0], d[len(d)-1]
	return first != '.' && first != '-' && last != '.' && last != '-'
}

// CheckBlockGroupDomains lowercases and trims each domain, keeps a leading
// "www." as typed, drops duplicates and refuses anything the shell would not
// match.
func CheckBlockGroupDomains(raw json.RawMessage) (json.RawMessage, string) {
	var list []string
	if json.Unmarshal(raw, &list) != nil || list == nil {
		return nil, "domains must be a list of domains such as \"example.com\""
	}
	out := []string{}
	for _, d := range list {
		d = strings.ToLower(strings.TrimSpace(d))
		if !validBlockDomain(d) {
			return nil, fmt.Sprintf("%q is not a site address: give a domain such as example.com, without https:// or a path", d)
		}
		if !slices.Contains(out, d) {
			out = append(out, d)
		}
	}
	if len(out) > maxBlockGroupDomains {
		return nil, fmt.Sprintf("domains holds at most %d sites", maxBlockGroupDomains)
	}
	b, _ := json.Marshal(out)
	return b, ""
}

// CheckBlockGroupMinutes takes the daily allowance in whole minutes.
func CheckBlockGroupMinutes(raw json.RawMessage) (json.RawMessage, string) {
	var n int
	if json.Unmarshal(raw, &n) != nil || n < 1 || n > maxBlockGroupMinutes {
		return nil, fmt.Sprintf("dailyLimitMinutes must be a whole number from 1 to %d", maxBlockGroupMinutes)
	}
	return json.RawMessage(strconv.Itoa(n)), ""
}
