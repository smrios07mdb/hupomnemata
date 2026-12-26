# hupo-brand Specification

## Purpose
Hupomnemata's brand layer on top of OpenTodo: the typefaces and other visual identity that set this fork apart, kept separate from upstream code.

## Requirements

### Requirement: Brand heading and monospace typefaces
The web app SHALL render the display step and the two largest heading steps (page titles and section headings at the 28 px, 22 px and 20 px sizes) in Newsreader, and all monospace text in IBM Plex Mono. Body, list, control and metadata text, the smaller heading steps (14 px headings and the 16 px title step), bare heading elements that use no brand step, and the focus and display-mode titles SHALL stay in the interface typeface (Inter). When the active theme sets its own font, the headings SHALL use the theme's font instead of Newsreader. An element that explicitly asks for the sans-serif, serif or monospace family SHALL keep that family. Both typefaces SHALL be bundled with the app and served from its own origin, SHALL cover Latin text only, and SHALL never be requested from another host. While a brand font loads, text SHALL be shown at once in the fallback font. Heading text outside the Latin range SHALL render in the interface typeface, as it does without the brand layer; monospace text outside the Latin range SHALL render in the system monospace font. This is presentation only: it reads and writes no data and behaves the same offline once the app is cached.

#### Scenario: Page title in the brand serif
- **WHEN** a user opens a page whose title uses the 22 px page-title step
- **THEN** the title renders in Newsreader and the list items below it render in Inter

#### Scenario: Code in the brand monospace
- **WHEN** a note contains inline code
- **THEN** the code renders in IBM Plex Mono

#### Scenario: A theme's font wins
- **WHEN** the active theme sets a serif, monospace or installed font
- **THEN** headings render in the theme's font, not Newsreader

#### Scenario: Smaller headings unchanged
- **WHEN** a settings section heading uses the 14 px heading step
- **THEN** it renders in Inter

#### Scenario: Focus and display-mode titles unchanged
- **WHEN** the focus screen or display mode shows the current task's title
- **THEN** the title renders in Inter

#### Scenario: Non-Latin heading
- **WHEN** a page title is written in Cyrillic, Greek or CJK script
- **THEN** the title's characters render in Inter or the system sans-serif font, as without the brand layer, and the Newsreader file is not fetched for them

#### Scenario: No third-party font request
- **WHEN** the app loads with the network inspector open
- **THEN** both brand fonts come from the app's own origin and no request goes to any other host

#### Scenario: Font file fails to load
- **WHEN** a brand font file cannot be loaded
- **THEN** the text shows at once in the fallback stack, with no invisible text
