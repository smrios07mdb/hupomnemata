## MODIFIED Requirements

### Requirement: Blocked page
The server SHALL serve `/hupo/blocked.html` to anyone, signed in or not, as a static page that runs no script and loads nothing from another origin. Its reason line SHALL follow the URL's hash: `#focus`, `#schedule` or `#limit`. A browser that has the web app installed SHALL show the server's blocked page, never the app: the web app's service worker SHALL answer a navigation under `/hupo/` with the server's document, sandboxed once refusal is on, and SHALL keep answering `/` with the app.

#### Scenario: Signed out
- **WHEN** a browser with no session opens `/hupo/blocked.html#focus`
- **THEN** the answer is 200 `text/html`, the page shows "This site is blocked right now" and the focus reason, and makes no request to another origin

#### Scenario: Web app installed
- **WHEN** a browser whose page is controlled by the web app's service worker opens `/hupo/blocked.html#schedule`
- **THEN** the page is the server's blocked page with the schedule reason, not the app, and opening `/` afterwards still shows the app
