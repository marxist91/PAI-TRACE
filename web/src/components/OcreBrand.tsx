import { useState } from 'react';
import { Moon, Sun } from '@phosphor-icons/react';

const themeKey = 'pia-trace-theme';
try {
  if (localStorage.getItem(themeKey) === 'dark') document.documentElement.dataset.theme = 'dark';
} catch {
  /* Le stockage est facultatif sur un poste partagé. */
}

export function ThemeSwitch({ className = '' }: { className?: string }) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function toggle() {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      /* Thème temporaire. */
    }
  }
  const label = dark ? 'Passer au thème clair' : 'Passer au thème sombre';
  return (
    <button type="button" className={`icon ${className}`} title={label} aria-label={label} onClick={toggle}>
      {dark ? <Sun size={22} /> : <Moon size={22} />}
    </button>
  );
}

export function OcreBrand() {
  return (
    <span className="brand">
      <span className="seal">
        <img src="/togo-port-logo.jpg" alt="" />
      </span>
      <span>
        PIA-TRACE<small>Port Autonome de Lomé</small>
      </span>
    </span>
  );
}
