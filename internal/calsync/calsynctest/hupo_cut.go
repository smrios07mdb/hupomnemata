package calsynctest

import (
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"

	"github.com/OpenTodoApp/opentodo/internal/caldav"
)

// Fork-only: answers cut short at Server.Limit members.

// cutShort is the 507 a server adds for the calendar when its answer does not
// hold every member (RFC 6578 3.6).
func cutShort(base string) string {
	return `<d:response><d:href>` + caldav.Esc(base) + `</d:href><d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response>`
}

// syncPage answers a sync-collection since a change (-1: from the start) with
// at most Limit members, in the order they last changed. Its token continues
// after them.
func (s *Server) syncPage(w http.ResponseWriter, base string, c *Calendar, since int) {
	last := map[string]change{}
	for _, ch := range c.log {
		if ch.seq > since {
			last[ch.member] = ch
		}
	}
	page := make([]change, 0, len(last))
	for _, ch := range last {
		if since >= 0 || !ch.deleted {
			page = append(page, ch)
		}
	}
	sort.Slice(page, func(i, j int) bool { return page[i].seq < page[j].seq })
	token, cut := s.token(c), ""
	if len(page) > s.Limit {
		page, cut = page[:s.Limit], cutShort(base)
		token = "http://fake.example/sync/" + strconv.Itoa(page[len(page)-1].seq)
	}
	var inner strings.Builder
	for _, ch := range page {
		href := base + url.PathEscape(ch.member)
		if ch.deleted {
			inner.WriteString(`<d:response><d:href>` + caldav.Esc(href) + `</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`)
			continue
		}
		inner.WriteString(response(href, `<d:getetag>`+caldav.Esc(c.objects[ch.member].ETag)+`</d:getetag>`))
	}
	inner.WriteString(cut)
	if cut == "" || !s.NoNextPage {
		inner.WriteString(`<d:sync-token>` + token + `</d:sync-token>`)
	}
	s.multistatus(w, inner.String())
}
