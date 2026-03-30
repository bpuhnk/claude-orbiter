/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: '#1a1a2e',
          card: '#16213e',
          elevated: '#0f3460'
        },
        accent: {
          DEFAULT: '#e94560',
          muted: '#533483'
        }
      }
    }
  },
  plugins: []
}
