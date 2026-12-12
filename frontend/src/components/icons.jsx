const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

export const Shield = ({ className = 'w-6 h-6', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6l-8-3Z" /></svg>
)
export const ShieldCheck = ({ className = 'w-6 h-6', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6l-8-3Z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
)
export const Lock = ({ className = 'w-6 h-6', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /><path d="M12 14.5v2.5" /></svg>
)
export const Unlock = ({ className = 'w-6 h-6', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8" /></svg>
)
export const Check = ({ className = 'w-4 h-4', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} strokeWidth={3} {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
)
export const Stop = ({ className = 'w-6 h-6', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><circle cx="12" cy="12" r="9" /><path d="M6 18 18 6" /></svg>
)
export const Signal = ({ className = 'w-4 h-4', ...p }) => (
  <svg viewBox="0 0 24 24" className={className} {...base} {...p}><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16.5a5 5 0 0 1 6 0" /><circle cx="12" cy="20" r=".8" fill="currentColor" /></svg>
)
