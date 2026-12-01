import { useEffect, useRef } from 'react'

/** Opens a native <dialog> as modal while `open` is true; `onOpen` runs each time it opens. */
export function useModalDialog(open: boolean, onOpen?: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  const opened = useRef(onOpen)
  opened.current = onOpen
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      opened.current?.()
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])
  return ref
}
