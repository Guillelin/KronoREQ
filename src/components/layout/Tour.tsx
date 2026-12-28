import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import type { Dict } from '../../i18n/locales/es';

type Box = [left: number, top: number, width: number, height: number];

// Zonas del esquema en % de su tamaño. Siguen la disposición de App/TopBar: si cambia, hay que actualizarlas.
const STEPS: { id: keyof Dict['help']['steps']; box: Box }[] = [
  { id: 'collection', box: [0.5, 10, 21, 32] },
  { id: 'variables', box: [60, 1.5, 19, 7] },
  { id: 'send', box: [23, 10, 76, 7] },
  { id: 'configure', box: [23, 19, 38, 79] },
  { id: 'response', box: [62, 19, 37, 79] },
  { id: 'flows', box: [9, 1.5, 22, 7] },
  { id: 'keyboard', box: [33, 1.5, 25, 7] },
  { id: 'again', box: [80, 1.5, 19, 7] },
];

const place = ([left, top, width, height]: Box) => ({ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` });

/** Avance automático; no arranca solo si el sistema pide menos movimiento. */
function useSteps(count: number, seconds: number) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setIndex((index + 1) % count), seconds * 1000);
    return () => clearTimeout(timer);
  }, [index, playing, count, seconds]);
  return { index, setIndex, playing, setPlaying };
}

/** Recorrido animado: señala en un esquema de la ventana dónde se hace cada cosa. */
export function Tour() {
  const { index, setIndex, playing, setPlaying } = useSteps(STEPS.length, 6);
  const step = STEPS[index];
  const title = t(`help.steps.${step.id}.title`);
  const bar = 'absolute rounded bg-raised';

  return (
    <section className="flex flex-col gap-3" aria-label={t('help.tour')}>
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border bg-bg text-muted [container-type:inline-size]" aria-hidden>
        <div className="absolute inset-x-0 top-0 h-[9%] border-b border-border bg-panel" />
        <div className="absolute left-[1.5%] top-[3%] text-[2cqw] font-semibold text-fg">KronoREQ</div>
        <div className="absolute left-[10%] top-[3%] flex gap-[1cqw] text-[1.6cqw]"><span className="text-fg">{t('topbar.requests')}</span><span>{t('topbar.flows')}</span><span>{t('topbar.stress')}</span></div>
        <div className="absolute left-[34%] top-[2.5%] h-[4.5%] w-[24%] rounded border border-border px-[1%] text-[1.5cqw]">Ctrl K</div>
        <div className="absolute left-[61%] top-[2.5%] flex h-[4.5%] w-[17%] gap-[1%]"><span className="flex-1 rounded border border-border" /><span className="w-[45%] rounded bg-raised text-center text-[1.4cqw]">{t('topbar.variables')}</span></div>
        <div className="absolute left-[81%] top-[2.5%] flex items-center gap-[1cqw] text-[1.8cqw]"><span>?</span><span className="rounded border border-border px-[0.5cqw] text-[1.3cqw]">Aa</span><span>☀</span><span>◐</span></div>
        <div className="absolute bottom-0 left-0 top-[9%] w-[22%] border-r border-border bg-panel" />
        {[13, 19, 25, 31, 37].map((top, i) => (
          <div key={top} className={bar} style={{ top: `${top}%`, left: i ? '4%' : '2%', width: i ? '15%' : '17%', height: '3%' }} />
        ))}
        <div className="absolute left-[24%] top-[11%] flex h-[5%] w-[74%] gap-[1%]"><span className="w-[8%] rounded bg-raised" /><span className="flex-1 rounded border border-border" /><span className="w-[10%] rounded bg-accent" /></div>
        <div className="absolute left-[24%] top-[20%] flex gap-[1cqw] text-[1.4cqw]"><span className="text-fg">{t('request.mainRest')}</span><span>{t('request.headers')}</span><span>{t('request.auth')}</span><span>{t('request.assertions')}</span></div>
        <div className="absolute bottom-[3%] left-[24%] top-[26%] w-[36%] rounded border border-border" />
        <div className="absolute left-[63%] top-[20%] flex gap-[1cqw] text-[1.4cqw]"><span className="rounded bg-ok/20 px-[0.5cqw] text-ok">200 OK</span><span>142 ms</span></div>
        {[27, 33, 39, 45, 51].map((top, i) => (
          <div key={top} className={bar} style={{ top: `${top}%`, left: `${64 + (i % 2) * 2}%`, width: `${30 - (i % 3) * 5}%`, height: '3%' }} />
        ))}
        <div className="absolute rounded-md border-2 border-accent bg-accent/15 transition-all duration-500" style={place(step.box)} />
      </div>
      <div className="min-h-16" aria-live={playing ? 'off' : 'polite'}>
        <p className="text-sm font-semibold">{index + 1}. {title}</p>
        <p className="text-muted">{t(`help.steps.${step.id}.text`)}</p>
      </div>
      <div className="flex items-center justify-center gap-1">
        <button type="button" className="btn px-2 text-xs" aria-label={playing ? t('help.pause') : t('help.play')} onClick={() => setPlaying(!playing)}>
          {playing ? '❚❚' : '▶'}
        </button>
        {STEPS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className="p-1"
            aria-label={t('help.step', { n: i + 1, title: t(`help.steps.${s.id}.title`) })}
            aria-current={i === index}
            onClick={() => {
              setIndex(i);
              setPlaying(false);
            }}
          >
            <span className={`block h-2 w-2 rounded-full ${i === index ? 'bg-accent' : 'bg-border'}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
