'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { api, single, type BrowserSession } from '@/lib/auth/client';
import { profile } from '@/modules/users/dto';

const themes = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const;
export type Theme = (typeof themes)[number]['value'];

export function applyPreference(preference: string) {
  const value = preference.toLowerCase();
  document.documentElement.setAttribute('data-theme', value);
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
  const [preference, setTheme] = useState(initial.toLowerCase());
  const theme = auth?.cache ? initial.toLowerCase() : preference;
  const Current = themes.find((t) => t.value === theme)?.Icon ?? Monitor;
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
      setTheme(value);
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
