import { toStylesheet } from '@proov/tokens';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { LangProvider } from './i18n.js';
import './styles.css';
import { ToastProvider } from './ui.js';
import { keepHandoff } from './website-handoff.js';

// Design tokens → CSS variables (the one source of colours, radii, spacing, fonts).
const tokens = document.createElement('style');
tokens.textContent = toStylesheet();
document.head.prepend(tokens);

keepHandoff();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      {(lang) => (
        // A new key re-renders everything in the chosen language.
        <ToastProvider key={lang}>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </ToastProvider>
      )}
    </LangProvider>
  </StrictMode>,
);
