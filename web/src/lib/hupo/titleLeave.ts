// A title still being typed is saved when the field is not left first (OpenSpec change
// save-title-on-leave): the page hides or closes, or the field goes away (Back, another
// task in the same place). A field that goes away gets no blur event.
import { useEffect, useRef } from 'react'

/** Calls `save` as the page hides or closes, and with `gone` as the caller unmounts. */
export function useSaveOnLeave(save: (gone: boolean) => void): void {
  // The last render's: its task is the one that was being typed in.
  const latest = useRef(save)
  latest.current = save
  useEffect(() => {
    const unload = () => latest.current(false)
    const onHide = () => { if (document.visibilityState === 'hidden') unload() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', unload)
    window.addEventListener('beforeunload', unload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', unload)
      window.removeEventListener('beforeunload', unload)
      latest.current(true)
    }
  }, [])
}
