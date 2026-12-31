import { INVENTORY_TYPES } from '../config.js';

const PAGE = 250; // Torn's largest
const MOST_PAGES = 20;

/**
 * Everything the user could sell: Map of item id to {units, displayed}. Equipped and faction items are
 * left out. Torn asks for one category at a time. problems lists the categories that failed.
 */
export async function loadInventory(client, onprogress = () => {}) {
  const owned = new Map();
  const problems = [];
  const failed = [];
  const add = (id, units, displayed) => {
    const entry = owned.get(id) ?? { units: 0, displayed: 0 };
    owned.set(id, { units: entry.units + units, displayed: entry.displayed + displayed });
  };
  let done = 0;

  async function category(cat) {
    const found = [];
    for (let page = 0; page < MOST_PAGES; page++) {
      const { inventory, _metadata } = await client.request('/user/inventory', { cat, limit: PAGE, offset: page * PAGE });
      found.push(...inventory.items);
      if (!inventory.items.length || !_metadata?.links?.next) break;
    }
    // Added only once complete, so a failure part way cannot show half a category as if it were all.
    for (const item of found) if (!item.equipped && !item.faction_owned) add(item.id, item.amount, 0);
  }
  async function displayCase() {
    const { display } = await client.request('/user/display');
    for (const item of display.items) add(item.id, item.quantity, item.quantity);
  }
  await Promise.all([...INVENTORY_TYPES.map((cat) => [cat, () => category(cat)]), ['Display case', displayCase]]
    .map(async ([name, action]) => {
      try {
        await action();
      } catch (error) {
        failed.push(name);
        problems.push(error.message);
      }
      onprogress(++done, INVENTORY_TYPES.length + 1);
    }));
  if (failed.length > INVENTORY_TYPES.length) throw new Error(problems[0]);
  return { owned, failed: failed.sort(), problems: [...new Set(problems)] };
}
