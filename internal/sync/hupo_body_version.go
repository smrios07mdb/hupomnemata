package sync

import (
	"fmt"
	"hash/fnv"
	"slices"
	"strings"
)

// waitingMark is what a body version carries beside the clock while lines wait
// to be merged (fork change hupo-rewrite-waiting-lines). A line can arrive with
// an earlier clock than the text already there, which leaves the clock as it
// was; naming the lines makes the version change all the same, so a rewrite
// that passes the version check has seen every line it replaces. FNV-1a, since
// the device computes the same mark without waiting (web/src/lib/hupo).
func waitingMark(waiting []PendingAppend) string {
	if len(waiting) == 0 {
		return ""
	}
	ids := make([]string, len(waiting))
	for i, a := range waiting {
		ids[i] = a.ID
	}
	slices.Sort(ids)
	h := fnv.New32a()
	_, _ = h.Write([]byte(strings.Join(ids, ",")))
	return fmt.Sprintf("+%08x", h.Sum32())
}
