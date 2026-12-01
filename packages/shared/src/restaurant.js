/**
 * Restaurant mode: a store whose category is 'restaurant' sells dishes, keeps opening hours and runs a kitchen.
 *
 * Pure and dependency-free, so the API (which enforces), the storefront (which shows) and the app (which edits)
 * all compute "open now", "sold out today" and the order steps the same way. Restaurants are in India: every time
 * here is India Standard Time, UTC+5:30 all year (no daylight saving).
 */

export const RESTAURANT_CATEGORY = 'restaurant';
export const isRestaurant = (business) => business?.category === RESTAURANT_CATEGORY;

/** Food type marks, as printed on Indian menus: green square (veg), red (non-veg), brown/amber (egg). */
export const DIETS = Object.freeze(['veg', 'nonveg', 'egg']);
export const DIET_LABELS = Object.freeze({ veg: 'Veg', nonveg: 'Non-veg', egg: 'Contains egg' });

/** Days in JavaScript's getUTCDay order. */
export const WEEK_DAYS = Object.freeze(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
export const MAX_SLOTS_PER_DAY = 2;

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MINUTES = 24 * 60;

/** The wall-clock in India for an instant: day index (0 = Sunday), minutes since midnight, and YYYY-MM-DD. */
export const istClock = (now = Date.now()) => {
  const d = new Date(new Date(now).getTime() + IST_OFFSET_MS);
  return {
    day: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    date: d.toISOString().slice(0, 10),
  };
};

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

/**
 * One slot as a span of minutes from the start of its own day. A close at or before the open runs past midnight
 * (19:00–01:00), and 00:00 as a close means midnight.
 */
const span = (slot) => {
  const open = toMinutes(slot.open);
  const close = toMinutes(slot.close);
  return { open, close: close <= open ? close + DAY_MINUTES : close };
};

const formatTime = (minutes) => {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Whether the restaurant is taking orders at `now`, and when that changes.
 *   { open: true, closesAt: '23:00' }
 *   { open: false, opensAt: '19:00', opensInDays: 0 }   // later today (1 = tomorrow, …)
 *   { open: false }                                       // no opening in the coming week
 * Hours switched off (or never set) mean always open: the owner still has "pause ordering".
 */
export const openingStatus = (hours, now = Date.now()) => {
  if (!hours?.enabled) return { open: true };
  const { day, minutes } = istClock(now);
  const slotsOn = (d) => (hours.days?.[WEEK_DAYS[((d % 7) + 7) % 7]] ?? []).map(span);

  // Yesterday's late slots reach into today; today's run from their own start.
  for (const s of slotsOn(day - 1)) {
    if (s.close > DAY_MINUTES && minutes < s.close - DAY_MINUTES) return { open: true, closesAt: formatTime(s.close) };
  }
  for (const s of slotsOn(day)) {
    if (minutes >= s.open && minutes < s.close) return { open: true, closesAt: formatTime(s.close) };
  }
  // Up to a week ahead inclusive: a restaurant open one day a week reopens on the same weekday.
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const next = slotsOn(day + ahead)
      .map((s) => s.open)
      .filter((open) => ahead > 0 || open > minutes)
      .sort((a, b) => a - b)[0];
    if (next !== undefined) return { open: false, opensAt: formatTime(next), opensInDays: ahead };
  }
  return { open: false };
};

/** "Sold out today" is a date, so a dish comes back by itself the next morning. */
export const isSoldOutToday = (product, now = Date.now()) => Boolean(product?.soldOutOn) && product.soldOutOn === istClock(now).date;

/** Why a restaurant cannot take an order right now, or null when it can. FSSAI comes first: it is the law. */
export const restaurantOrderBlock = (business, settings, now = Date.now()) => {
  if (!isRestaurant(business)) return null;
  if (!business.fssai) return { code: 'RESTAURANT_NOT_READY', status: { open: false } };
  const status = openingStatus(settings?.openingHours, now);
  return status.open ? null : { code: 'RESTAURANT_CLOSED', status };
};

/** Order statuses in kitchen words. The stored statuses are the shop ones; only what people read changes. */
export const RESTAURANT_STATUS_LABELS = Object.freeze({
  NEW: 'New order',
  PENDING_PAYMENT: 'Awaiting payment',
  PAYMENT_VERIFIED: 'Payment verified',
  CONFIRMED: 'Accepted',
  PREPARING: 'Preparing',
  READY_TO_SHIP: 'Ready',
  SHIPPED: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
});

/** Labels for a takeaway order, where the food is collected instead of delivered. */
export const restaurantStatusLabel = (status, pickup) => {
  if (pickup && status === 'READY_TO_SHIP') return 'Ready for pickup';
  if (pickup && status === 'DELIVERED') return 'Picked up';
  return RESTAURANT_STATUS_LABELS[status] ?? status;
};

/** The steps the customer sees on the tracking page: takeaway skips "out for delivery". */
export const restaurantTimeline = (pickup) => [
  { status: 'CONFIRMED', label: 'Order accepted' },
  { status: 'PREPARING', label: 'Preparing your food' },
  { status: 'READY_TO_SHIP', label: pickup ? 'Ready for pickup' : 'Ready' },
  ...(pickup ? [] : [{ status: 'SHIPPED', label: 'Out for delivery' }]),
  { status: 'DELIVERED', label: pickup ? 'Picked up' : 'Delivered' },
];

/** The kitchen's next step for an order, as one big button in the app; null when nothing is left to do. */
export const nextKitchenStep = (status, pickup) => {
  switch (status) {
    case 'NEW':
    case 'PAYMENT_VERIFIED': return 'CONFIRMED';
    case 'CONFIRMED': return 'PREPARING';
    case 'PREPARING': return 'READY_TO_SHIP';
    case 'READY_TO_SHIP': return pickup ? 'DELIVERED' : 'SHIPPED';
    case 'SHIPPED': return 'DELIVERED';
    default: return null;
  }
};
