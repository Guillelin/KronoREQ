import type { ReactNode } from 'react';

interface Props<T extends string> {
  tabs: { id: T; label: ReactNode }[];
  active: T;
  onChange: (id: T) => void;
  label: string;
}

export function Tabs<T extends string>({ tabs, active, onChange, label }: Props<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 border-b border-border">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={tab.id === active}
          onClick={() => onChange(tab.id)}
          className={`-mb-px border-b-2 px-3 py-1.5 text-xs ${tab.id === active ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
