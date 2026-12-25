'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { api, single, type BrowserSession } from '@/lib/auth/client';
import { profile } from '@/modules/users/dto';

const themes = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const;
export type Theme = (typeof themes)[number]['value'];

function resolvedPreference(preference: string): Theme {
  const value = preference.toLowerCase();
  if (value === 'light' || value === 'dark') return value;
  const saved = document.cookie
    .split('; ')
    .find((part) => part.startsWith('ums_theme='))
    ?.slice(10);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyPreference(preference: string) {
  const value = resolvedPreference(preference);
  document.documentElement.setAttribute('data-theme', value);
  if (preference.toLowerCase() === 'system') return;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `ums_theme=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function ThemePicker({
  initial,
  auth,
  compact = false,
}: {
  compact?: boolean;
  initial: string;
  auth?: BrowserSession | undefined;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const theme = useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
      return () => {
        observer.disconnect();
      };
    },
    () => resolvedPreference(document.documentElement.dataset.theme ?? 'system'),
    () => initial.toLowerCase(),
  );
  const Current = themes.find((t) => t.value === theme)?.Icon ?? Sun;
  useEffect(() => {
    applyPreference(initial);
  }, [initial]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  async function choose(value: Theme) {
    if (saving || theme === value) return;
    setError(false);
    setSaving(true);
    try {
      if (auth) {
        const { data } = await api('me', single(profile), {
          method: 'PATCH',
          auth,
          body: { theme: value.toUpperCase() },
        });
        auth.cache?.setQueryData(['me', data.id], data);
        void auth.cache?.invalidateQueries({ queryKey: ['users'] });
      }
      applyPreference(value);
      menu.current?.hidePopover();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  const picker = (
    <div
      role="group"
      aria-label="Color theme"
      className="relative flex rounded-xl border border-line bg-surface print:hidden"
    >
      {themes.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          className="group grid size-11 cursor-pointer place-items-center rounded-xl text-muted hover:text-ink aria-pressed:text-action"
          aria-label={`${label} theme`}
          title={`${label} theme`}
          aria-pressed={theme === value}
          disabled={saving}
          onClick={() => {
            void choose(value);
          }}
        >
          <span className="grid size-9 place-items-center rounded-lg group-hover:bg-canvas group-aria-pressed:bg-action/10">
            <Icon size={18} aria-hidden="true" />
          </span>
        </button>
      ))}
      {error && (
        <span
          className="absolute top-full right-0 z-20 mt-2 w-44 rounded-lg border border-line bg-surface p-3 text-sm text-danger"
          role="alert"
        >
          Could not save theme. Try again.
        </span>
      )}
    </div>
  );
  if (!compact) return picker;
  return (
    <>
      <div className="hidden md:block">{picker}</div>
      <button
        type="button"
        aria-label="Choose color theme"
        className="icon-button md:hidden"
        popoverTarget={id}
      >
        <Current size={19} />
      </button>
      <div
        popover="auto"
        id={id}
        ref={menu}
        className="fixed top-16 right-4 bottom-auto left-auto m-0 overflow-visible rounded-xl bg-surface shadow-lg"
      >
        {picker}
      </div>
    </>
  );
}
