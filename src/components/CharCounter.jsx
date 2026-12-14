import { cx } from '../ui.jsx'

// "12/120" under a field; turns red past the limit
export const CharCounter = ({ value, max }) => (
  <span aria-live="polite" className={cx('block text-right font-mono text-[11px]', value > max ? 'text-rose-600' : 'text-muted')}>{value}/{max}</span>
)
