## MODIFIED Requirements

### Requirement: Devices cache events for offline display
A device SHALL keep the occurrences and subscriptions it last fetched in local storage and render the calendar views from that cache, so Day, Week, Plan, Month and Year open offline with the events as of the last refresh. The device SHALL refresh the cache when a calendar view opens and the cache is older than 10 minutes or does not cover the view's days, when the server signals a change over the live channel, and when the connection returns; it SHALL fetch other date ranges on demand while online. A range of up to 92 days SHALL be fetched padded by up to 28 days on each side within 92 days; a wider range (several months, a year) SHALL be fetched as asked, at most 373 days, as consecutive requests of at most 92 days whose occurrences and subscriptions are merged by id and replace the cache together. A range asked for while another loads SHALL be loaded too, not dropped: the device SHALL then hold both, without the days between them, at most the three ranges asked for last. A failed request SHALL keep the previous cache, and SHALL NOT drop another range: the newest range asked for that the device does not hold SHALL then be requested on its own. The cache is per device and never synced.

#### Scenario: Open the week offline
- **WHEN** the device is offline and the user opens the Week view
- **THEN** the events fetched last time are drawn and the toolbar shows "Calendars as of <time>"

#### Scenario: Server refreshed a subscription
- **WHEN** a scheduled fetch changes a subscription's events while a device shows the Day view online
- **THEN** the device receives the change within a minute without reloading

#### Scenario: Beyond the cache offline
- **WHEN** the device is offline and the user navigates to a week outside the cached range
- **THEN** no events are drawn for it and the toolbar says calendars are unavailable offline for those days

#### Scenario: Sign-out clears the cache
- **WHEN** the user signs out on a device
- **THEN** its cached events and subscriptions are deleted with the rest of the local data

#### Scenario: A year in pieces
- **WHEN** the Year of 2026 opens with no cache
- **THEN** the device requests 1 January to 2 April, 3 April to 3 July, 4 July to 3 October and 4 October to 31 December, stores each event once, and the cache covers the year

#### Scenario: Two ranges at once
- **WHEN** a view asks for a range months away while another range is still loading
- **THEN** both ranges are loaded and their events are shown

#### Scenario: One of two ranges fails
- **WHEN** the request for one range fails while another range is waiting
- **THEN** the waiting range is still requested and its events are shown

