/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        aegis: { navy: '#0b1f3a', blue: '#14507a', accent: '#f59e0b', danger: '#dc2626', safe: '#16a34a' }
      }
    }
  },
  plugins: []
}
