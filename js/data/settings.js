import { DEFAULT_SETTINGS, SALE_FEES } from '../config.js';

const SETTINGS = 'torn-money.settings';
const KEY = 'torn-money.key';

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS)) ?? {};
    const settings = { ...DEFAULT_SETTINGS, ...saved };
    if (!SALE_FEES[settings.saleVenue]) settings.saleVenue = DEFAULT_SETTINGS.saleVenue;
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS }; // unreadable settings should not stop the app opening
  }
}

export const saveSettings = (settings) => localStorage.setItem(SETTINGS, JSON.stringify(settings));

// The key lasts for the tab unless the user opts in. github.io storage is shared by every project
// site on the same account, so persistence should be a choice.
export const loadKey = () => sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
export const isKeyRemembered = () => localStorage.getItem(KEY) !== null;

export function saveKey(key, remember) {
  clearKey();
  (remember ? localStorage : sessionStorage).setItem(KEY, key);
}

export function clearKey() {
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
}

export function clearSettings() {
  localStorage.removeItem(SETTINGS);
}
