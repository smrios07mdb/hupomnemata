/*
 * The fetch the OpenTodo client uses (Hupomnemata P6, D10). In the app it is
 * the HTTP plugin's: the request leaves from Rust, so the server's CORS list
 * (http and https origins only) never meets the popover's tauri://localhost
 * origin. The plugin keeps no cookie jar, and which URLs it may reach is the
 * popover's capability (`src-tauri/capabilities/default.json`), the same
 * three origins `normalizeServer` takes. Outside Tauri (tests, `vite`) it is
 * the page's own fetch.
 */
import { fetch as pluginFetch } from '@tauri-apps/plugin-http'

import { inTauri } from '../native'

export const apiFetch: typeof fetch = (input, init) =>
  inTauri() ? pluginFetch(input, init) : globalThis.fetch(input, init)
