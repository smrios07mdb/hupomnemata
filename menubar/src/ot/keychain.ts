/*
 * The API token in the macOS Keychain (Hupomnemata P6, D7), through the
 * shell's `keychain_get` / `keychain_set` / `keychain_clear` commands
 * (src-tauri/src/keychain.rs). The token never goes to web storage.
 * Outside Tauri (a browser, `npm run dev`) it lives in memory only.
 */
import { invoke } from '@tauri-apps/api/core'

import { inTauri } from '../native'

let memory: string | null = null

export async function readToken(): Promise<string | null> {
  if (!inTauri()) return memory
  return (await invoke<string | null>('keychain_get')) ?? null
}

export async function saveToken(token: string): Promise<void> {
  if (!inTauri()) {
    memory = token
    return
  }
  await invoke('keychain_set', { token })
}

export async function clearToken(): Promise<void> {
  if (!inTauri()) {
    memory = null
    return
  }
  await invoke('keychain_clear')
}
