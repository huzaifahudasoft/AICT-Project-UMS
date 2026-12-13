'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';

const themes = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const;
type Theme = (typeof themes)[number]['value'];

function applyPreference(value: Theme) {
  document.documentElement.setAttribute('data-theme', value);
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `ums_theme=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState(initial);

  return (
    <div role="group" aria-label="Color theme" className="flex print:hidden">
      {themes.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          className="group grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:text-ink aria-pressed:text-action"
          aria-label={`${label} theme`}
          title={`${label} theme`}
          aria-pressed={theme === value}
          onClick={() => {
            applyPreference(value);
            setTheme(value);
          }}
        >
          <span className="grid size-9 place-items-center rounded-lg group-hover:bg-canvas group-aria-pressed:bg-action/10">
            <Icon size={19} aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}
