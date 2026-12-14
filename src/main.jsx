import { createRoot } from 'react-dom/client';
import { initPlatform } from './platform/index.js';

// The app is imported after the platform is ready: some of its modules read window.API on import.
initPlatform()
  .then(() => import('./Root.jsx'))
  .then((mod) => {
    const Root = mod.default;
    createRoot(document.getElementById('root')).render(<Root />);
  })
  .catch((err) => {
    console.error("Startup failed", err);
    document.getElementById('root').textContent = `Startup failed: ${err?.message ?? err}`;
  });
