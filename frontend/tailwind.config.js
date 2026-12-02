/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f3f5ef',
          100: '#e2eae0',
          500: '#315746',
          600: '#284a3c',
          700: '#243f35',
          800: '#1e382e',
          900: '#172d25'
        },
        verdict: {
          verified: '#3d694d',
          false: '#a25243',
          misleading: '#a87542',
          partially: '#946634',
          unverified: '#737d73'
        }
      }
    }
  },
  plugins: []
};
