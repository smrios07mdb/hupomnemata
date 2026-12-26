/*
 * The popover's own start-up, loaded by `main.tsx` for every window but the
 * breathing overlays (chunk 96): they never reach the server or the
 * Keychain, so none of this is in their bundle path.
 */
import { StrictMode } from 'react'
import type { Root } from 'react-dom/client'

import App from './App'

export function mountPopover(root: Root): void {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
