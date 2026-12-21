import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {AppErrorBoundary} from './components/AppErrorBoundary';
import {reportCrashCode} from './utils/crashCodes';
import './index.css';

const isDesktopApp = Boolean(
  (window as unknown as {komaDesktop?: {isDesktopApp?: boolean}}).komaDesktop?.isDesktopApp,
);

if (isDesktopApp) {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((reg) => void reg.unregister()))
      .catch(() => {});
  }
} else if ('serviceWorker' in navigator && import.meta.env.PROD) {
  registerSW({
    immediate: false,
  });
}

window.addEventListener('error', (event) => {
  const target = event.error ?? event.message;
  reportCrashCode('KOMA-1008', target);
});

window.addEventListener('unhandledrejection', (event) => {
  reportCrashCode('KOMA-1008', event.reason);
});

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
