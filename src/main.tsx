import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './webmcp/applyVerifiedProfileCorrections';
import App from './App.tsx';
import {CvI18nProvider} from './components/cv/copy';
import './index.css';

const rootElement = document.getElementById('root');
const staticCv = document.getElementById('static-cv');

if (!rootElement) {
  throw new Error('Root element #root is missing.');
}

/** The page starts as plain HTML. It makes room as soon as the app has drawn the full version. */
function hideStaticCv(): void {
  if (!rootElement!.hasChildNodes()) return;
  document.documentElement.setAttribute('data-app-hydrated', 'true');
  staticCv?.setAttribute('hidden', '');
  observer.disconnect();
}

const observer = new MutationObserver(hideStaticCv);
observer.observe(rootElement, {childList: true});

createRoot(rootElement).render(
  <StrictMode>
    <CvI18nProvider locale={document.documentElement.lang === 'en' ? 'en' : 'de'}>
      <App />
    </CvI18nProvider>
  </StrictMode>,
);
