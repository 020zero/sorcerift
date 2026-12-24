import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';
import './ui-theme.css';
import './branding.css';
import './floating-controls.css';
import './environment.css';
import './home-screen.css';
import './mage-gallery.css';
import './arena-gallery.css';
import './guide-screen.css';
import './arena-theme.css';
import './gameplay-polish.css';

const staging = import.meta.env.MODE === 'staging';
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    {staging && (
      <aside className="environment-indicator" aria-label="TEST environment">
        TEST · STAGING
      </aside>
    )}
  </React.StrictMode>,
);
