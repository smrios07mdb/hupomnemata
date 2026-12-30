## MODIFIED Requirements

### Requirement: Edits are queued offline and converge on the calendar
A device SHALL apply an edit to its local copy of the event at once and queue one command per event in a local outbox; later edits of the same event SHALL be merged into that command, a delete SHALL replace it, and an edit that returns the event to what it was SHALL remove it. An edit made on a copy of the event from before an answer or a refresh SHALL apply to the event as it is now, also when a move has given it a new id, and SHALL NOT draw it twice. A device SHALL send queued commands, one at a time and in order, when it is online, at start and when the calendar views refresh, and SHALL keep the user's pending edits visible when it refetches events. A delete that waits, also offline, SHALL keep its event hidden. A delete SHALL wait 8 seconds before it is sent, so Undo can cancel it. Undo of a delete SHALL bring the event back with the changes made just before it, which SHALL still be sent. When the delete may already have reached the calendar, the device SHALL write the event again to find out, and when the calendar no longer holds it SHALL say that Undo cannot bring it back. The device SHALL say an event is deleted or gone only when the server answered a write with 404. When it cannot find the event after an unanswered request, after looking well beyond the days it knew, it SHALL report an edit as not applied because the event changed, and SHALL fetch the events again. An edit the server refuses (409, 404, 403, 422 or 400) SHALL be removed from the outbox, the event restored and the reason shown. A command that fails while the device is online (a 5xx, a 429, an unreachable calendar, or no answer) SHALL NOT be retried automatically: it SHALL stay in the outbox as a visible failed state with Retry and Discard. Every view that draws the event SHALL mark it as not saved. A failed delete SHALL show its event again, as it was on screen: Retry SHALL hide it and send the delete again, Discard SHALL keep it, and a later edit of it SHALL also send the changes made before the delete. A request that got no answer, or a 5xx, MAY have reached the calendar: the device SHALL remember it, and SHALL ask the server what the event holds before it reports a failure or a refusal. When the calendar holds what was sent, the device SHALL treat it as saved and send what is left against the event's new id and version. A 409 after such a request, while the server still lists the old version, SHALL keep the command as failed and SHALL NOT report a refusal. A command made while the device is offline SHALL wait, shown as pending, and SHALL be sent when the device is back online. Signing out SHALL delete the outbox. Devices SHALL converge on the calendar's state: after a refusal or a success every device reads the event from the server.

#### Scenario: Edit offline
- **WHEN** the device is offline and the user moves an event twice and renames it
- **THEN** one command holds the final time and title, the block shows the new time at once, and when the device comes online it sends one request

#### Scenario: Refetch keeps a pending edit
- **WHEN** the events cache is refreshed while a command is queued
- **THEN** the event is drawn with the queued change

#### Scenario: Two devices offline
- **WHEN** two devices move the same event offline and reconnect one after the other
- **THEN** the first one's edit is written, the second gets 409 `event_changed`, restores the event and shows the first one's time

#### Scenario: Refused edit
- **WHEN** a queued edit reaches the server after the user turned "Edit events in OpenTodo" off
- **THEN** the device drops the command, restores the event and shows that editing is off for the connection

#### Scenario: Sign out
- **WHEN** the user signs out with edits queued
- **THEN** the queue is deleted with the rest of the local data

#### Scenario: Move then move back
- **WHEN** the user moves an event and, before it is sent, moves it back
- **THEN** the command is removed and no request is made

#### Scenario: Second edit after a move was answered
- **WHEN** the user moves an event and renames it from a popover still showing the event from before the answer
- **THEN** the calendar holds the new time and title, and the event is drawn once

#### Scenario: Lost answer
- **WHEN** the answer to a move is lost and the user renames the event meanwhile
- **THEN** the device finds the move in the calendar, sends the title against the event's new id, and reports no failure

#### Scenario: The request never arrived
- **WHEN** a request is lost on the way and the device is online
- **THEN** the command shows as failed with Retry and Discard, and Retry sends every change made to the event

#### Scenario: Moved by someone else while a request was lost
- **WHEN** a request is lost and someone moves the event a week away in their calendar app
- **THEN** the device finds it, draws it at its new time and says it changed, and never says it was deleted

#### Scenario: Undo a delete while the earlier edit is being sent
- **WHEN** the user moves an event, deletes it before the move is answered and presses Undo
- **THEN** the event is drawn at its new time, the calendar holds it there and no delete is sent

#### Scenario: Undo after the delete arrived
- **WHEN** the user presses Undo after the calendar holds the delete, also when the answer to the delete was lost
- **THEN** the event is not drawn and a message says Undo cannot bring it back

#### Scenario: The calendar refuses a delete
- **WHEN** the device is online, the user deletes an event and the server answers 502 `calendar_unreachable`
- **THEN** the event is shown again, also after a refresh, marked not saved, and its popover offers Retry and Discard

#### Scenario: Delete while offline
- **WHEN** the device is offline and the user deletes an event
- **THEN** the event stays hidden while the delete waits

