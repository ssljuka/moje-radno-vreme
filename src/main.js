// Ulazna tačka UI-ja
import { APP_NAME } from './core/app.js';
import { startApp } from './ui/app.js';
import { registerServiceWorker, requestPersistence } from './ui/pwa.js';

document.title = APP_NAME;
document.querySelector('#app-title').textContent = APP_NAME;
startApp();
// Offline rad i trajno čuvanje (T-16); greška ovde ne sme da zaustavi aplikaciju
registerServiceWorker({ banner: document.querySelector('#update-banner') }).catch((err) => console.warn('Service Worker:', err));
requestPersistence();
