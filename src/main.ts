import './style.css';
import { EventLog } from './storage/log';
import { App } from './ui/app';

const root = document.getElementById('app') as HTMLElement;

async function boot(): Promise<void> {
  try {
    await new App(root, await EventLog.open()).start();
  } catch (e) {
    root.textContent = `The app cannot start: ${String(e)}. Private browsing may block storage.`;
  }
}

// Two open tabs would each keep their own state and miss sounds played by the other.
if (navigator.locks) {
  void navigator.locks.request('absolute-pitch-trainer', { ifAvailable: true }, async (lock) => {
    if (!lock) {
      root.textContent = 'The app is already open in another tab. Close that tab, then reload this one.';
      return;
    }
    await boot();
    await new Promise(() => undefined);
  });
} else {
  void boot();
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('sw.js').catch(() => undefined);
}
