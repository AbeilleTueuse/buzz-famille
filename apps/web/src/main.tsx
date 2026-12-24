import gsap from 'gsap';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// Lisse les micro-stalls CPU (ex. Jaguar PS4 Linux) pour éviter les sauts brusques de tweens
gsap.ticker.lagSmoothing(120, 16);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Élément #root introuvable dans index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
