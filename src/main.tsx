import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { useLocaleStore } from './i18n';
import './index.css';

// Al cambiar de idioma se vuelve a montar la app: cada t() se reevalúa sin hooks por componente.
function Root() {
  const locale = useLocaleStore((s) => s.locale);
  document.documentElement.lang = locale;
  return <App key={locale} />;
}

void useLocaleStore.getState().init();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
