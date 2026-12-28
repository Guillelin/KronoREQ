import { useState } from 'react';
import { installExamples, prepareStressExample } from '../../hooks/installExamples';
import { dict, t, type Key } from '../../i18n';
import { useFlowStore } from '../../store/useFlowStore';
import { useUiStore, type Tutorial as Kind } from '../../store/useUiStore';
import { Mascot } from '../common/Mascot';

interface Action {
  label: Key;
  run: () => void;
  /** Cierra la ayuda y lleva a la vista para practicar. */
  leaves: boolean;
}

const go = (kind: Kind) => {
  const ui = useUiStore.getState();
  if (kind === 'flow') useFlowStore.getState().select('example-flow');
  ui.setView(kind === 'flow' ? 'flows' : 'stress');
  ui.setHelpOpen(false);
};

// Pasos con botón: crean el ejemplo o llevan a la vista donde se practica.
const ACTIONS: Partial<Record<`${Kind}.${string}`, Action>> = {
  'flow.example': { label: 'tutorial.createFlow', run: installExamples, leaves: false },
  'flow.open': { label: 'tutorial.goFlow', run: () => (installExamples(), go('flow')), leaves: true },
  'stress.example': { label: 'tutorial.createStress', run: prepareStressExample, leaves: false },
  'stress.run': { label: 'tutorial.goStress', run: () => (prepareStressExample(), go('stress')), leaves: true },
};

/** Resalta {{variables}} y «nombres de botones» para que el texto se lea como instrucciones. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\{\{\w+\}\}|«[^»]+»)/).map((part, i) =>
        part.startsWith('{{') ? (
          <code key={i} className="rounded bg-raised px-1 font-mono text-accent">{part}</code>
        ) : part.startsWith('«') ? (
          <strong key={i} className="text-fg">{part.slice(1, -1)}</strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Tutoriales guiados de flujos y estrés, con un ejemplo real que se crea con un clic. */
export function Tutorial({ initial }: { initial: Kind }) {
  const [kind, setKind] = useState<Kind>(initial);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Set<string>>(new Set());
  const steps = Object.entries(dict().tutorial[kind]);
  const [id, step] = steps[index];
  const action = ACTIONS[`${kind}.${id}`];
  const last = index === steps.length - 1;

  const choose = (next: Kind) => {
    setKind(next);
    setIndex(0);
  };

  return (
    <section className="flex flex-col gap-3" aria-label={t('tutorial.tab')}>
      <div role="tablist" className="flex gap-2">
        {(['flow', 'stress'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} className={`btn text-xs ${kind === k ? 'border-accent text-accent' : ''}`} onClick={() => choose(k)}>
            {t(k === 'flow' ? 'tutorial.flowTab' : 'tutorial.stressTab')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[220px_1fr] gap-4">
        <ol className="flex flex-col gap-0.5 text-xs" aria-label={t(kind === 'flow' ? 'tutorial.flowTab' : 'tutorial.stressTab')}>
          {steps.map(([stepId, s], i) => (
            <li key={stepId}>
              <button
                type="button"
                aria-current={i === index ? 'step' : undefined}
                onClick={() => setIndex(i)}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${i === index ? 'bg-raised text-fg' : 'text-muted hover:bg-raised'}`}
              >
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${i < index ? 'bg-ok/20 text-ok' : i === index ? 'bg-accent text-accent-fg' : 'bg-raised'}`}>
                  {i < index ? '✓' : i + 1}
                </span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>

        <article className="flex min-h-72 flex-col gap-3 rounded-lg border border-border p-4" aria-live="polite">
          <div className="h-1.5 w-full overflow-hidden rounded bg-raised" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1}>
            <div className="h-full bg-accent transition-all duration-300" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
          </div>
          <p className="label">{t('tutorial.progress', { n: index + 1, total: steps.length })}</p>
          <div className="flex items-start gap-3">
            <Mascot mood={last ? 'happy' : 'idle'} size={56} />
            <div className="flex flex-col gap-2">
              <h3 className="text-base font-semibold">{step.title}</h3>
              <p className="leading-relaxed"><Rich text={step.text} /></p>
            </div>
          </div>
          {step.tip && (
            <p className="rounded-md border border-accent/40 bg-accent/10 p-2 text-xs">
              <strong>{t('common.tip')}:</strong> <Rich text={step.tip} />
            </p>
          )}
          {action && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-primary self-start"
                onClick={() => {
                  action.run();
                  if (!action.leaves) setDone(new Set(done).add(`${kind}.${id}`));
                }}
              >
                {t(action.label)}
              </button>
              {done.has(`${kind}.${id}`) && <span role="status" className="text-xs text-ok">{t('tutorial.created')}</span>}
            </div>
          )}
          {last && <p className="text-xs text-ok">{t('tutorial.finished')}</p>}
          <div className="mt-auto flex justify-between">
            <button type="button" className="btn text-xs" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t('tutorial.prev')}</button>
            {last ? (
              <button type="button" className="btn text-xs" onClick={() => setIndex(0)}>{t('tutorial.restart')}</button>
            ) : (
              <button type="button" className="btn btn-primary text-xs" onClick={() => setIndex(index + 1)}>{t('tutorial.next')}</button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
