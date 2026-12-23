## ADDED Requirements

### Requirement: Stretching videos from the popover
While signed in, the popover SHALL show a `Stretch` row under the `Breathe` row's place, whether or not that row shows. Its button SHALL open and close the list of videos, each with its name and, when known, its length in minutes. One click on a video SHALL open `https://www.youtube.com/watch?v=<id>` in the default browser, hide the popover and close the list. The shell SHALL build that address itself and SHALL refuse an id that is not 11 characters of `A-Z a-z 0-9 _ -`. The popover's content security policy SHALL NOT change and the app SHALL NOT play or fetch any video itself. The list SHALL be kept per Mac and SHALL work offline; the videos themselves need a connection. It SHALL start with six follow-along videos, two each of about 5, 10 and 20 minutes.

#### Scenario: Open a video
- **WHEN** the user opens the Stretch list and clicks a video
- **THEN** the default browser opens that video on YouTube and the popover hides

#### Scenario: A bad id
- **WHEN** `stretch_open` is called with anything but an 11-character video id, such as a full link
- **THEN** nothing is opened and Spotify is not asked

#### Scenario: Empty list
- **WHEN** every video has been removed
- **THEN** the list says to add one in Settings, also after a restart

### Requirement: Stretching pauses Spotify
Opening a stretching video SHALL pause Spotify with one pause, never a play or a toggle, and SHALL NOT launch a closed Spotify. The app SHALL NOT start the music again because of the video; a breathing session that had paused Spotify SHALL NOT play it again at its end. Starting or resuming a focus keeps its own "play on focus" rule.

#### Scenario: Music playing
- **WHEN** Spotify is playing and the user clicks a video
- **THEN** Spotify is paused once and stays paused

#### Scenario: Spotify closed or not installed
- **WHEN** Spotify is closed or not installed and the user clicks a video
- **THEN** the video opens and Spotify is not launched

#### Scenario: During a breathing session that paused the music
- **WHEN** a video is opened and the breathing session then ends
- **THEN** Spotify stays paused

### Requirement: Stretching videos edited in Settings
Settings › Stretch SHALL add a video from a pasted link and a video name, with an optional length of 1 to 600 whole minutes; move a video up or down; and remove one, with Undo. A link SHALL be accepted only when it is `https`, its host is `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be`, it has no user name or port, and it names one video. A refused entry SHALL say how to fix it and SHALL NOT change the list. A video already in the list SHALL NOT be added twice.

#### Scenario: Add a video
- **WHEN** the user pastes `https://youtu.be/<id>`, types a name and presses Add
- **THEN** the video is last in the list, in Settings and in the popover

#### Scenario: Look-alike or unsafe link
- **WHEN** the user pastes a link such as `http://youtube.com/watch?v=<id>`, `https://youtube.com.example.com/watch?v=<id>`, `https://youtube.com@example.com/watch?v=<id>` or `https://notyoutube.com/watch?v=<id>`
- **THEN** nothing is added and the field says to paste a `youtube.com` or `youtu.be` video link

#### Scenario: Reorder and remove
- **WHEN** the user moves a video up, removes another and presses Undo
- **THEN** the popover lists the videos in the new order, with the removed one back in its place
