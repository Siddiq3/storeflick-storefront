import { DIETS, isSoldOutToday, openingStatus } from '@storeflick/shared';

/**
 * Restaurant mode on the storefront, as pure functions. "Open now" and "sold out today" are worked out from the
 * hours and dates the API sends, at the moment the shopper looks, so a cached page never shows yesterday's answer.
 * The API checks both again when the order is placed.
 */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The API's restaurant block, kept to the fields the storefront uses; null for a shop. */
export const toRestaurant = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  return {
    fssai: /^\d{14}$/.test(raw.fssai ?? '') ? raw.fssai : null,
    acceptingOrders: raw.acceptingOrders === true,
    openingHours: raw.openingHours?.enabled ? raw.openingHours : null,
    packagingFee: Number.isInteger(raw.packagingFee) && raw.packagingFee > 0 ? raw.packagingFee : 0,
    minOrderValue: Number.isInteger(raw.minOrderValue) && raw.minOrderValue > 0 ? raw.minOrderValue : 0,
  };
};

/** "19:30" → "7:30 PM", the way Indian menus and boards write it. */
export const clock12 = (hhmm) => {
  if (!HHMM.test(hhmm ?? '')) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};

/**
 * Whether the restaurant can take an order now, and the one line that says so.
 *   { canOrder: true,  tone: 'open',   text: 'Open now', detail: 'Closes at 11 PM' }
 *   { canOrder: false, tone: 'closed', text: 'Closed now', detail: 'Opens tomorrow at 12 PM' }
 */
export const restaurantStatus = (restaurant, now = Date.now()) => {
  if (!restaurant) return { canOrder: true, tone: 'open', text: '', detail: '' };
  if (!restaurant.acceptingOrders) {
    return { canOrder: false, tone: 'closed', text: 'Not taking online orders yet', detail: 'You can look at the menu.' };
  }
  const status = openingStatus(restaurant.openingHours ?? undefined, now);
  if (status.open) {
    return { canOrder: true, tone: 'open', text: 'Open now', detail: status.closesAt ? `Closes at ${clock12(status.closesAt)}` : '' };
  }
  const day = status.opensInDays === 0 ? 'today' : status.opensInDays === 1 ? 'tomorrow' : null;
  return {
    canOrder: false,
    tone: 'closed',
    text: 'Closed now',
    detail: status.opensAt ? `Opens ${day ? `${day} ` : ''}at ${clock12(status.opensAt)}` : 'Check back soon.',
  };
};

export const dishDiet = (product) => (DIETS.includes(product?.diet) ? product.diet : null);
export const dishSoldOut = (product, now = Date.now()) => Boolean(product?.soldOut) || isSoldOutToday(product, now);

/**
 * The menu, in the owner's section order: each category that has dishes, then anything not in a category.
 * Categories come sorted by the API; products keep the order they were listed in.
 */
export const menuSections = (categories, products) => {
  const byCategory = new Map();
  for (const p of products) {
    const key = p.categoryId ?? '';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(p);
  }
  const sections = categories
    .filter((c) => byCategory.has(c.categoryId))
    .map((c) => ({ id: `menu-${c.slug ?? c.categoryId}`, title: c.name, dishes: byCategory.get(c.categoryId) }));
  const known = new Set(categories.map((c) => c.categoryId));
  const rest = products.filter((p) => !p.categoryId || !known.has(p.categoryId));
  if (rest.length) sections.push({ id: 'menu-more', title: sections.length ? 'More dishes' : 'Menu', dishes: rest });
  return sections;
};

/* ───────────── Delivery or takeaway ───────────── */

const ORDER_TYPE_KEY = 'storeflick.order-type.v1';

/** The shopper's choice on the menu, carried to checkout. Kept on this device only. */
export const saveOrderType = (type, storage = globalThis.localStorage) => {
  try { storage.setItem(ORDER_TYPE_KEY, type === 'pickup' ? 'pickup' : 'delivery'); } catch { /* private mode: checkout asks again */ }
};

export const loadOrderType = (storage = globalThis.localStorage) => {
  try { return storage.getItem(ORDER_TYPE_KEY) === 'pickup' ? 'pickup' : 'delivery'; } catch { return 'delivery'; }
};

/** Which kinds the store offers: ['delivery'], ['pickup'] or both. */
export const orderTypes = (delivery) => {
  const kinds = new Set((delivery?.methods ?? []).map((m) => (m.kind === 'pickup' ? 'pickup' : 'delivery')));
  return ['delivery', 'pickup'].filter((k) => kinds.has(k));
};
