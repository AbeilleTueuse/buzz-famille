import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'buzz-navy': '#0B132B',
        'buzz-surface': '#1C2541',
        'buzz-yellow': '#FFD166',
        'buzz-coral': '#FF5A5F',
        'buzz-cyan': '#00C2FF',
        'buzz-green': '#06D6A0',
        'buzz-violet': '#9B5DE5',
      },
      boxShadow: {
        cartoon: '0 6px 0 rgba(0, 0, 0, 0.35)',
      },
    },
  },
  plugins: [],
};

export default config;
