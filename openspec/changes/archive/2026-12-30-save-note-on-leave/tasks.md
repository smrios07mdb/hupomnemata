## 1. Fix, with tests

- [x] 1.1 Keep a note's document on the device until its save is done, and merge it at the next start (`web/src/lib/hupo/noteLeave.test.tsx`)
- [x] 1.2 Apply the Markdown source as the page closes (same file)
- [x] 1.3 Remove the kept text on sign-out, and keep none after it (same file, `accountStorage.test.ts`)
- [x] 1.4 Try a reload, a closed tab, a second device and an encrypted account in Chromium

## 2. Records and checks

- [x] 2.1 Add the changelog fragment and list the edited upstream lines.
- [x] 2.2 Run the checks the change touches; the pull request's CI runs the full suites.
