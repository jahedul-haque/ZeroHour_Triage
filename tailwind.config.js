/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        triage: {
          red: '#DC2626',
          redLight: '#FEE2E2',
          redBorder: '#F87171',
          yellow: '#D97706',
          yellowLight: '#FEF3C7',
          yellowBorder: '#FBBF24',
          green: '#059669',
          greenLight: '#D1FAE5',
          greenBorder: '#34D399',
        }
      }
    },
  },
  plugins: [],
}
