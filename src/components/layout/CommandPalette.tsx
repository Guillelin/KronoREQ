import { useEffect, useMemo, useRef, useState } from 'react';
import { PROTOCOL_LABEL } from '../../core/factories';
import { allRequests } from '../../core/tree';
import type { Protocol } from '../../core/types';
import { quickRequest } from '../../hooks/quickRequest';
import { useWorkspace } from '../../hooks/useWorkspace';
import { LOCALE_NAMES, t, useLocaleStore, type Locale } from '../../i18n';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useEnvStore } from '../../store/useEnvStore';
import { useRequestStore } from '../../store/useRequestStore';
import { useUiStore } from '../../store/useUiStore';

interface Command {
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, setView, toggleContrast, toggleTheme, toggleSidebar, setHelpOpen } = useUiStore();
  const collections = useCollectionStore((s) => s.collections);
  const { exportWorkspace, importWorkspace } = useWorkspace();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (paletteOpen) {
      setQuery('');
      setIndex(0);
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [paletteOpen]);

  const commands = useMemo<Command[]>(() => {
    const newRequest = (protocol: Protocol) => () => quickRequest(protocol);
    return [
      ...(Object.keys(PROTOCOL_LABEL) as Protocol[]).map((p) => ({ label: t('palette.newRequest', { protocol: PROTOCOL_LABEL[p] }), run: newRequest(p) })),
      { label: t('palette.goHome'), run: () => setView('home') },
      { label: t('palette.goIntegrations'), run: () => setView('integrations') },
      { label: t('palette.goReports'), run: () => setView('reports') },
      { label: t('palette.goAgent'), run: () => setView('agent') },
      { label: t('palette.goRequests'), run: () => setView('requests') },
      { label: t('palette.goFlows'), run: () => setView('flows') },
      { label: t('palette.goStress'), run: () => setView('stress') },
      { label: t('palette.help'), run: () => setHelpOpen(true) },
      { label: t('palette.tutorialFlow'), run: () => setHelpOpen(true, 'flow') },
      { label: t('palette.tutorialStress'), run: () => setHelpOpen(true, 'stress') },
      { label: t('palette.theme'), run: toggleTheme },
      { label: t('palette.contrast'), run: toggleContrast },
      { label: t('palette.sidebar'), run: toggleSidebar },
      ...(Object.keys(LOCALE_NAMES) as Locale[]).map((l) => ({ label: t('palette.language', { name: LOCALE_NAMES[l] }), run: () => useLocaleStore.getState().setPreference(l) })),
      { label: t('palette.export'), run: exportWorkspace },
      { label: t('palette.import'), run: importWorkspace },
      { label: t('palette.clearVars'), run: () => useEnvStore.getState().clearRuntime() },
      ...collections.flatMap((c) =>
        allRequests(c).map((r) => ({
          label: t('palette.open', { name: r.name }),
          hint: `${c.name} · ${PROTOCOL_LABEL[r.protocol]}`,
          run: () => {
            useRequestStore.getState().open(r.id);
            setView('requests');
          },
        })),
      ),
    ];
  }, [collections, setView, toggleContrast, toggleTheme, toggleSidebar, setHelpOpen, exportWorkspace, importWorkspace]);

  const results = commands.filter((c) => `${c.label} ${c.hint ?? ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 12);
  const execute = (command?: Command) => {
    if (!command) return;
    setPaletteOpen(false);
    command.run();
  };

  return (
    <dialog ref={dialog} aria-label={t('palette.aria')} onClose={() => setPaletteOpen(false)} className="mx-auto mt-24 w-[560px] max-w-[95vw] rounded-lg border border-border bg-panel p-0 text-fg backdrop:bg-black/50">
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={`cmd-${index}`}
        className="w-full border-b border-border bg-transparent px-4 py-3 outline-none"
        placeholder={t('palette.placeholder')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
          if (e.key === 'Enter') execute(results[index]);
        }}
      />
      <ul id="palette-list" role="listbox" className="max-h-80 overflow-auto py-1">
        {results.map((c, i) => (
          <li key={c.label + i} id={`cmd-${i}`} role="option" aria-selected={i === index} onMouseEnter={() => setIndex(i)} onClick={() => execute(c)} className={`flex cursor-pointer justify-between px-4 py-2 text-xs ${i === index ? 'bg-raised' : ''}`}>
            <span>{c.label}</span>
            {c.hint && <span className="text-muted">{c.hint}</span>}
          </li>
        ))}
        {results.length === 0 && <li className="px-4 py-2 text-xs text-muted">{t('palette.empty')}</li>}
      </ul>
    </dialog>
  );
}
