// Fork-only (Hupomnemata P11b): Outlook cancelled meetings in calendar feeds.

package calfeed

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"testing"
)

func hupoEvent(uid, summary, transp, start, extra string) string {
	return "BEGIN:VEVENT\r\nUID:" + uid + "\r\nDTSTAMP:20261001T000000Z\r\nSUMMARY:" + summary +
		"\r\nSTATUS:CONFIRMED\r\nTRANSP:" + transp + "\r\nX-MICROSOFT-CDO-BUSYSTATUS:" +
		map[string]string{"TRANSPARENT": "FREE", "OPAQUE": "BUSY"}[transp] +
		"\r\nDTSTART:" + start + "\r\nDURATION:PT30M\r\n" + extra + "END:VEVENT\r\n"
}

// hupoFetch serves the events as a calendar and returns each occurrence as "summary@start".
func hupoFetch(t *testing.T, events ...string) []string {
	t.Helper()
	body := "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:Microsoft Exchange Server 2010\r\n" + strings.Join(events, "") + "END:VCALENDAR\r\n"
	srv := serve(t, func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(body)) })
	res, err := localFetcher().Fetch(context.Background(), &Subscription{URL: srv.URL})
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, o := range res.Occurrences {
		out = append(out, o.Summary+"@"+o.Start.T.UTC().Format("0102T1504"))
	}
	sort.Strings(out)
	return out
}

func hupoWant(t *testing.T, got []string, want ...string) {
	t.Helper()
	sort.Strings(want)
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("occurrences = %q, want %q", got, want)
	}
}

func TestHupoFreeCanceledIsHidden(t *testing.T) {
	hupoWant(t, hupoFetch(t, hupoEvent("a", "Canceled: Sync", "TRANSPARENT", "20261020T150000Z", "")))
}

func TestHupoCancelledSpellingAndCaseAreHidden(t *testing.T) {
	hupoWant(t, hupoFetch(t,
		hupoEvent("a", "Cancelled: Sync", "TRANSPARENT", "20261020T150000Z", ""),
		hupoEvent("b", "  canceled: sync", "TRANSPARENT", "20261021T150000Z", "")))
}

func TestHupoBusyCanceledStays(t *testing.T) {
	hupoWant(t, hupoFetch(t, hupoEvent("a", "Canceled: Sync", "OPAQUE", "20261020T150000Z", "")),
		"Canceled: Sync@1020T1500")
}

func TestHupoNormalFreeEventStays(t *testing.T) {
	hupoWant(t, hupoFetch(t, hupoEvent("a", "Focus", "TRANSPARENT", "20261020T150000Z", "")),
		"Focus@1020T1500")
}

func TestHupoCanceledOverrideRemovesItsInstance(t *testing.T) {
	hupoWant(t, hupoFetch(t,
		hupoEvent("s", "Weekly", "OPAQUE", "20261020T150000Z", "RRULE:FREQ=WEEKLY;COUNT=3\r\n"),
		hupoEvent("s", "Canceled: Weekly", "TRANSPARENT", "20261027T160000Z", "RECURRENCE-ID:20261027T150000Z\r\n")),
		"Weekly@1020T1500", "Weekly@1103T1500")
}
