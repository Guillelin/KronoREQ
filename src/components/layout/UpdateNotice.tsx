import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from '../../i18n';
import { useUiStore } from '../../store/useUiStore';

/** Botón que aparece solo cuando hay una versión de KronoREQ más nueva publicada en GitHub. */
export function UpdateNotice() {
  const update = useUiStore((s) => s.update);
  if (!update) return null;
  return (
    <button type="button" className="btn border-accent text-xs text-accent" title={t('update.openPage')} onClick={() => void openUrl(update.url)}>
      {t('update.available', { v: update.version })}
    </button>
  );
}
