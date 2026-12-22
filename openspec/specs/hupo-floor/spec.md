# hupo-floor Specification

## Purpose
The minimum reading sizes and structure Hupomnemata holds Today, Inbox, Upcoming, a project and the task page to, on top of OpenTodo's design system and kept separate from upstream code.

## Requirements

### Requirement: Phone reading sizes
On a phone (below 768 px, or a touch screen less than 500 px tall), at the default text size, the web app SHALL draw running text and form fields at 16 px or more, second lines and table cells at 14 px or more, and no text under 12 px, with 12 px used only for tags. A theme's list size SHALL NOT lower these sizes. The device's and browser's text size SHALL still scale them. Sizes from 768 px are those of `design-system`. This is presentation only: it reads and writes no data and behaves the same offline.

#### Scenario: A list on a phone
- **WHEN** a user opens Today on a 390 px wide phone
- **THEN** task titles are 16 px, the line of facts under a title is 14 px and the tab bar's labels are 13 px

#### Scenario: Desktop unchanged
- **WHEN** the same list is opened 1280 px wide
- **THEN** its titles keep the list step of 13 px

### Requirement: One heading on the task page
The phone task page SHALL have exactly one level-one heading, which names the task, or "Untitled" for a task with an empty title.

#### Scenario: Screen reader on the task page
- **WHEN** a screen reader user opens a task on a phone
- **THEN** the page's one level-one heading reads the task's title

#### Scenario: A Heading 1 in the notes
- **WHEN** a task's notes hold a Heading 1
- **THEN** the notes draw it one level down, and the page still has one level-one heading

### Requirement: A reminder does not compete with the screen's action
The buttons of an in-app reminder SHALL NOT use the filled primary style.

#### Scenario: Reminder over a list
- **WHEN** a reminder shows while a list is open on a phone
- **THEN** the add button is the only filled button on the screen
