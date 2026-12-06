'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { isTauriRuntime } from '@/lib/client/api';
import { getPreferenceRecord, savePreferenceRecord } from '@/lib/client/storage';

export type Theme = 'dark' | 'light';

function installDomMutationGuard() {
  if (typeof window === 'undefined' || typeof Node === 'undefined') return;
  const proto = Node.prototype as unknown as { __ziweiDomGuard?: boolean };
  if (proto.__ziweiDomGuard) return;
  proto.__ziweiDomGuard = true;

  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child && child.parentNode !== this) {
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null,
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return newNode;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

const ThemeContext = createContext<{
  theme: Theme;
  toggle: () => void;
}>({ theme: 'light', toggle: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    installDomMutationGuard();
    if (!isTauriRuntime() && 'serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    setMounted(true);

    let savedLocal: Theme | null = null;
    try {
      const raw = localStorage.getItem('ziwei-theme');
      if (raw === 'light' || raw === 'dark') {
        savedLocal = raw;
        setTheme(raw);
      }
    } catch {
      // ignore
    }

    if (!savedLocal) {
      void getPreferenceRecord('theme').then(pref => {
        if (pref && (pref.value === 'light' || pref.value === 'dark')) {
          setTheme(pref.value);
          try {
            localStorage.setItem('ziwei-theme', pref.value);
          } catch {
            // ignore
          }
        }
      });
    }

    const handleRemoteTheme = (evt: Event) => {
      const detail = (evt as CustomEvent<{ key?: string; value?: unknown }>).detail;
      if (detail?.key === 'theme' && (detail.value === 'light' || detail.value === 'dark')) {
        setTheme(detail.value);
        try {
          localStorage.setItem('ziwei-theme', detail.value);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('ziwei-preference-remote-change', handleRemoteTheme);
    return () => {
      window.removeEventListener('ziwei-preference-remote-change', handleRemoteTheme);
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme, mounted]);

  const toggle = () => {
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    try {
      localStorage.setItem('ziwei-theme', nextTheme);
    } catch {
      // ignore
    }
    void savePreferenceRecord('theme', nextTheme, { queueOutbox: true }).then(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ziwei-preference-local-change', {
            detail: { key: 'theme', value: nextTheme },
          }),
        );
      }
    });
    setTimeout(() => root.classList.remove('theme-transitioning'), 420);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
