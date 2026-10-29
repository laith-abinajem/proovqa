import { toStylesheet } from '@proov/tokens';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';
import { ToastProvider } from './ui.js';

// Design tokens → CSS variables (the one source of colours, radii, spacing, fonts).
const tokens = document.createElement('style');
tokens.textContent = toStylesheet();
document.head.prepend(tokens);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
