/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#14212F', 2: '#1B2A3B', 3: '#22344A', line: '#2E4560' },
        paper: { DEFAULT: '#E9EEF2', dim: '#9FB0C0', white: '#F7F8F6' },
        guard: { DEFAULT: '#5FC3B4', deep: '#1F6F66' },
        hold: { DEFAULT: '#F2A900', deep: '#8A6100' },
        frozen: { DEFAULT: '#D7263D', deep: '#8E1324' },
        released: { DEFAULT: '#2FA866', deep: '#17663D' },
        // legacy tokens from the template, kept for compatibility
        aegis: { navy: '#0b1f3a', blue: '#14507a', accent: '#f59e0b', danger: '#dc2626', safe: '#16a34a' },
      },
      fontFamily: {
        sans: ['"Archivo Variable"', 'Archivo', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        drop: { '0%': { transform: 'translateY(-100%)' }, '100%': { transform: 'translateY(0)' } },
        seal: { '0%': { transform: 'scale(1.6) rotate(-12deg)', opacity: '0' }, '60%': { transform: 'scale(.94) rotate(0)', opacity: '1' }, '100%': { transform: 'scale(1) rotate(0)' } },
        stamp: { '0%': { transform: 'scale(1.8) rotate(-14deg)', opacity: '0' }, '100%': { transform: 'scale(1) rotate(-6deg)', opacity: '1' } },
        frame: { '0%,100%': { boxShadow: 'inset 0 0 0 6px rgba(215,38,61,1)' }, '50%': { boxShadow: 'inset 0 0 0 6px rgba(215,38,61,.45)' } },
      },
      animation: {
        drop: 'drop .55s cubic-bezier(.2,.9,.25,1) both',
        seal: 'seal .7s .35s cubic-bezier(.2,.9,.25,1) both',
        stamp: 'stamp .45s cubic-bezier(.2,.9,.25,1) both',
        frame: 'frame 2.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
