import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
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

createRoot(document.getElementById('root')!).render(<App />);
