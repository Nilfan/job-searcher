/**
 * Keyboard behaviour of a star rating (a radio group): arrows move by one, Home/End jump,
 * a digit picks that value, Delete/Backspace/0 clears. Returns undefined for keys it does not handle.
 * Moving left from 1 stays at 1; clearing is always explicit.
 */
export function ratingFromKey(current: number | null, key: string, max: number): number | null | undefined {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(max, (current ?? 0) + 1)
    case 'ArrowLeft':
    case 'ArrowDown':
      return current === null ? 1 : Math.max(1, current - 1)
    case 'Home':
      return 1
    case 'End':
      return max
    case 'Delete':
    case 'Backspace':
    case '0':
      return null
    default: {
      const n = Number(key)
      return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined
    }
  }
}
