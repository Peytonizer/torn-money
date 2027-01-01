import { torn } from '../api/torn.js';
import { DEFAULT_SETTINGS, SALE_FEES } from '../config.js';
import { db } from '../data/db.js';
import { clearKey, clearSettings, isKeyRemembered, loadKey, loadSettings, saveKey, saveSettings } from '../data/settings.js';
import { fill, h, select, table } from './dom.js';

// Torn's API terms require this table wherever a key is entered (torn.com/api.html).
const TERMS = [
  ['Data storage', 'Only locally, in this browser'],
  ['Data sharing', 'Nobody'],
  ['Purpose of use', 'Personal gain: planning your own investments'],
  ['Key storage and sharing', 'Stored in this browser only, sent only to Torn, not shared'],
  ['Key access level', 'Public. Limited or custom is optional, to fill in your cash, bank merits, shares and net worth'],
];

// Only these are reset. The position, held flips, key and where they sell are the user's own facts.
const ASSUMPTIONS = ['hurdleApr', 'lookbackYears', 'liquidityCap'];

export function settingsPage(page) {
  const settings = loadSettings();
  const keyStatus = h('p', { className: 'status', role: 'status' }, loadKey() ? 'A key is saved.' : 'No key saved yet.');
  const keyInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: false, maxLength: 64 });
  const remember = h('input', { type: 'checkbox', checked: isKeyRemembered() });

  async function submitKey(event) {
    event.preventDefault();
    const key = keyInput.value.trim();
    if (!key) return;
    keyStatus.className = 'status';
    keyStatus.textContent = 'Checking the key…';
    torn.setKey(key);
    try {
      const { info } = await torn.request('/key/info');
      saveKey(key, remember.checked);
      const allowed = info.selections?.user ?? [];
      const readsPosition = ['Limited Access', 'Full Access'].includes(info.access.type)
        || (info.access.type === 'Custom' && ['money', 'stocks', 'merits'].every((name) => allowed.includes(name)));
      settings.autoFill = readsPosition;
      saveSettings(settings);
      keyInput.value = '';
      keyStatus.className = 'status good';
      keyStatus.textContent = `Key saved. Access level: ${info.access.type}.${readsPosition ? ' Stocks and bank will load your position when you open it.' : ''}`;
    } catch (error) {
      torn.setKey(loadKey());
      keyStatus.className = 'status bad';
      keyStatus.textContent = `Key not saved. ${error.message}`;
    }
  }

  const saved = h('p', { className: 'status good', role: 'status' });
  function change(name, value) {
    settings[name] = value;
    saveSettings(settings);
    saved.textContent = 'Saved.';
    markReset();
  }
  const numberField = (label, name, scale, { min, max, step }) => {
    const input = h('input', { type: 'number', min, max, step, value: Number((settings[name] * scale).toPrecision(6)) });
    input.addEventListener('change', () => {
      if (input.value === '' || !input.checkValidity()) {
        saved.textContent = '';
        input.reportValidity();
      } else change(name, Number(input.value) / scale);
    });
    return h('label', { className: 'field' }, label, input);
  };

  const fields = h('div', { className: 'controls' });
  const drawFields = () => fill(fields,
    numberField('Return to beat (% a year)', 'hurdleApr', 100, { min: 0, max: 1000, step: 'any' }),
    select('Where you sell', Object.entries(SALE_FEES).map(([key, venue]) => [key, venue.label]), settings.saleVenue, (value) => { change('venueChosen', true); change('saleVenue', value); }),
    select('Years to test', [5, 8, 10, 14].map((count) => [count, `Last ${count}`]), settings.lookbackYears, (value) => change('lookbackYears', Number(value))),
    numberField('Largest position (% of all units in the game)', 'liquidityCap', 100, { min: 0.001, max: 100, step: 'any' }));
  const reset = h('button', { type: 'button', onclick: () => {
    for (const name of ASSUMPTIONS) settings[name] = DEFAULT_SETTINGS[name];
    saveSettings(settings);
    drawFields();
    markReset();
    saved.textContent = 'Back to the starting values.';
  } }, 'Reset assumptions');
  // Greyed out when there is nothing to reset, so a forgotten change is easy to spot.
  function markReset() {
    reset.disabled = ASSUMPTIONS.every((name) => settings[name] === DEFAULT_SETTINGS[name]);
  }
  drawFields();
  markReset();

  page.append(
    h('h1', {}, 'Settings'),
    h('section', { className: 'panel' },
      h('h2', {}, 'Torn API key'),
      h('p', {}, 'A ', h('strong', {}, 'Public'), ' key is all this needs. Create one in Torn under Settings, API Keys.'),
      h('p', {}, 'To have the Stocks and bank page fill in your own position, use a Limited key instead, or a custom key that includes the user selections money, stocks, merits, job and jobpoints. The Net worth page also needs basic, networth and personalstats, My items needs inventory, display and bazaar, Merits needs honors and medals, and Battle stats needs battlestats.'),
      h('form', { onsubmit: submitKey },
        h('div', { className: 'controls' },
          h('label', { className: 'field' }, 'API key', keyInput),
          h('button', { className: 'primary' }, 'Check and save'),
          h('button', { type: 'button', onclick: () => {
            clearKey();
            torn.setKey(null);
            settings.autoFill = false;
            saveSettings(settings);
            keyStatus.className = 'status';
            keyStatus.textContent = 'Key removed.';
          } }, 'Remove key')),
        h('label', { className: 'check' }, remember, 'Remember on this device (otherwise it is forgotten when you close the tab)')),
      keyStatus,
      h('h3', {}, 'How your key and data are used'),
      table([{ label: 'Question', cell: (row) => row[0] }, { label: 'Answer', cell: (row) => row[1] }], TERMS)),
    h('section', { className: 'panel' },
      h('h2', {}, 'Assumptions'),
      h('p', { className: 'muted' }, 'A flip only counts as a win if it beats what the same cash would earn in the bank. The starting rate is reported for a 90-day deposit with all 10 bank merits. Replace it with the yearly rate your own bank page shows.'),
      fields,
      h('p', { className: 'muted small' }, 'Torn does not publish sales volume. The position limit is a guess that stops the app suggesting more than you could plausibly resell.'),
      reset,
      saved),
    h('section', { className: 'panel' },
      h('h2', {}, 'Clear everything'),
      h('p', {}, 'Removes your key, settings, saved cash and shares, and all downloaded prices from this browser.'),
      h('button', { onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        clearKey();
        clearSettings();
        torn.setKey(null);
        await db.clear();
        page.replaceChildren();
        settingsPage(page);
      } }, 'Clear all data')),
  );
}
