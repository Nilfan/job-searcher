import { useEffect, useRef, type SyntheticEvent } from 'react'

export interface ModalOptions {
  /** Runs each time the dialog opens. */
  onOpen?(): void
  /**
   * While true the dialog cannot be dismissed: Escape and a click on the backdrop do nothing (an operation runs).
   * The dialog's own buttons decide what is still allowed.
   */
  busy?: boolean
  /**
   * Called for Escape or a click on the backdrop when the dialog may be dismissed. Default: the dialog closes, which
   * fires its `close` event. Dismissing is always the same as Cancel: it never confirms anything.
   */
  onDismiss?(): void
}

/** Open modal dialogs, newest last (plan 7.9): the page behind stays locked until the last one closes. */
const openDialogs: HTMLDialogElement[] = []
/** Scroll positions of the page's scrolling elements when the first dialog opened. */
let frozen = new Map<Element, { top: number; left: number }>()

const insideOpenDialog = (node: EventTarget | null) =>
  node instanceof Element && openDialogs.some((d) => d.contains(node))

/** True when an element between `from` and its dialog can still scroll in this direction. */
function canScrollInside(from: Element, dialog: Element, dx: number, dy: number): boolean {
  for (let el: Element | null = from; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    const y = /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight
    const x = /(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth
    if (y && ((dy < 0 && el.scrollTop > 0) || (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1)))
      return true
    if (x && ((dx < 0 && el.scrollLeft > 0) || (dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1)))
      return true
    if (el === dialog) break
  }
  return false
}

/** The wheel never reaches the page behind: dialogs live inside the page's scrolling elements in the DOM. */
function onWheel(e: WheelEvent) {
  const dialog = openDialogs.at(-1)
  if (!dialog) return
  const target = e.target instanceof Element ? e.target : null
  if (!target || !dialog.contains(target) || !canScrollInside(target, dialog, e.deltaX, e.deltaY)) e.preventDefault()
}

/** Anything else that scrolls the page (keys, focus) is put back. */
function onScroll(e: Event) {
  const el = e.target instanceof Element ? e.target : e.target === document ? document.scrollingElement : null
  if (!el || insideOpenDialog(el)) return
  const at = frozen.get(el) ?? { top: 0, left: 0 }
  if (el.scrollTop !== at.top) el.scrollTop = at.top
  if (el.scrollLeft !== at.left) el.scrollLeft = at.left
}

function lockPage() {
  frozen = new Map()
  for (const el of document.querySelectorAll('*'))
    if (el.scrollTop || el.scrollLeft) frozen.set(el, { top: el.scrollTop, left: el.scrollLeft })
  document.documentElement.classList.add('modal-open')
  document.addEventListener('wheel', onWheel, { passive: false, capture: true })
  document.addEventListener('scroll', onScroll, true)
}

function unlockPage() {
  document.documentElement.classList.remove('modal-open')
  document.removeEventListener('wheel', onWheel, { capture: true })
  document.removeEventListener('scroll', onScroll, true)
  frozen = new Map()
}

/**
 * Opens a native <dialog> as modal while `open` is true (plan 7.9 for every dialog): a dimmed backdrop over the
 * whole window, the page behind neither clickable nor scrollable, Escape and a backdrop click dismiss it unless it
 * is busy, and focus goes back to where it was when it closes (native behaviour of modal dialogs).
 */
export function useModalDialog(open: boolean, options?: ModalOptions | (() => void)) {
  const ref = useRef<HTMLDialogElement>(null)
  const opts = typeof options === 'function' ? { onOpen: options } : (options ?? {})
  const latest = useRef(opts)
  latest.current = opts

  // Register/unregister with the page lock as the dialog opens and closes (also when it closes itself).
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const release = () => {
      const i = openDialogs.indexOf(dialog)
      if (i < 0) return
      openDialogs.splice(i, 1)
      if (openDialogs.length === 0) unlockPage()
    }
    if (open && !dialog.open) {
      latest.current.onOpen?.()
      if (openDialogs.length === 0) lockPage()
      openDialogs.push(dialog)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
    if (!open) release()
    dialog.addEventListener('close', release)
    return () => dialog.removeEventListener('close', release)
  }, [open])

  // Unmounted while open (e.g. the row it belongs to was removed): free the page.
  // The element is taken when the effect runs: React clears `ref.current` before unmount cleanups.
  useEffect(() => {
    const dialog = ref.current
    return () => {
      const i = dialog ? openDialogs.indexOf(dialog) : -1
      if (i >= 0) {
        openDialogs.splice(i, 1)
        if (openDialogs.length === 0) unlockPage()
      }
    }
  }, [])

  // Escape and backdrop click.
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const dismiss = () => {
      if (latest.current.onDismiss) latest.current.onDismiss()
      else dialog.close()
    }
    const onCancel = (e: Event) => {
      e.preventDefault()
      if (!latest.current.busy) dismiss()
    }
    // A press that starts and ends on the backdrop (outside the dialog box): text selection that ends outside does
    // not count.
    let downOutside = false
    const outside = (e: MouseEvent) => {
      if (e.target !== dialog) return false
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: MouseEvent) => (downOutside = outside(e))
    const onClick = (e: MouseEvent) => {
      if (downOutside && outside(e) && !latest.current.busy) dismiss()
      downOutside = false
    }
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('mousedown', onDown)
    dialog.addEventListener('click', onClick)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('mousedown', onDown)
      dialog.removeEventListener('click', onClick)
    }
  }, [])

  return ref
}

/**
 * `onClose` for a <dialog> that reacts only to its own closing. React passes a nested dialog's `close` event up the
 * component tree, so without this closing an inner dialog (e.g. a confirmation opened from Settings) closed the
 * outer one too (plan 7.9).
 */
export function ownClose(handler: () => void) {
  return (e: SyntheticEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) handler()
  }
}
