# Design

## D1. Type tokens only, in the fork's layer
`floor.css` raises `--ot-text-hint`, `--ot-text-meta`, `--ot-text-list`, `--ot-text-prose` and `--ot-text-h3` under the app's phone query. Editing `index.css` would conflict on upstream merges; editing class names on screens would too. `!important` is what holds the floor above a theme's rule, which outranks `:root`. Fields keep their own `max(16px, …)` rule, declared on the element.

## D2. The heading is separate from the field
The visible title is a textarea inside a wrapper `div`, which a heading cannot contain, so the page adds a visually hidden `h1`.

## Interface budget
No row, destination, task property, scroll region or shortcut is added. No data model or dependency change.
