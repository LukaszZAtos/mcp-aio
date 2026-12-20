import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {applyLang, DEFAULT_LANG, loadBootLang, readLang, saveLang, type Lang} from './lib/i18n';

// R391: the shell ships the Polish catalog only. Load the saved or `?lang=`
// catalog before the first render, so the first painted screen is already in
// the right language and no view sees a missing translation.
async function boot(): Promise<void> {
  const requested = readLang();
  let lang: Lang = requested;
  try {
    await loadBootLang(requested);
    saveLang(requested);
  } catch {
    lang = DEFAULT_LANG;
  }
  applyLang(lang);
  createRoot(document.getElementById('root')!).render(<App />);
}

void boot();
