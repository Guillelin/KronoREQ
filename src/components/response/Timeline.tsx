import type { Timings } from '../../core/types';
import { t } from '../../i18n';
import { topic } from '../../services/education';
import { DidacticTooltip } from '../common/DidacticTooltip';

/** Desglose del tiempo total: espera del servidor (TTFB) vs. descarga del cuerpo. */
export function Timeline({ timings }: { timings: Timings }) {
  const total = Math.max(timings.totalMs, 0.001);
  const rows = [
    { label: t('timeline.ttfb'), ms: timings.ttfbMs, offset: 0, color: 'bg-accent' },
    { label: t('timeline.download'), ms: timings.downloadMs, offset: timings.ttfbMs, color: 'bg-warn' },
  ];
  return (
    <div className="flex max-w-2xl flex-col gap-3 p-2">
      <p className="flex items-center gap-2 text-xs text-muted">
        {t('timeline.total')}: <strong className="text-fg">{timings.totalMs.toFixed(1)} ms</strong>
        <DidacticTooltip lesson={topic('ttfb')} />
      </p>
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[140px_1fr_80px] items-center gap-3 text-xs">
          <span className="text-muted">{row.label}</span>
          <div className="relative h-3 rounded bg-raised" role="img" aria-label={`${row.label}: ${row.ms.toFixed(1)} ms`}>
            <div
              className={`absolute h-3 rounded ${row.color}`}
              style={{ left: `${(row.offset / total) * 100}%`, width: `${Math.max((row.ms / total) * 100, 0.5)}%` }}
            />
          </div>
          <span className="text-right font-mono">{row.ms.toFixed(1)} ms</span>
        </div>
      ))}
    </div>
  );
}
