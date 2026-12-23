import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

try {
  const tg = (window as any).Telegram?.WebApp;
  tg?.ready();
  tg?.expand();
} catch { /* не Telegram */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
