import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { validatePickupContact } from '@/lib/checkout.js';
import {
  clock12, menuSections, orderTypes, restaurantStatus, toRestaurant, loadOrderType, saveOrderType, dishSoldOut,
} from '@/lib/restaurant.js';
import { DietMark, DishRow } from '@/components/Restaurant.jsx';

/** India time from a wall-clock reading; 1 Dec 2025 is a Monday. */
const ist = (day, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Date.UTC(2025, 10, 30 + day, h, m) - 330 * 60 * 1000;
};
const MON = 1;
const days = (extra) => ({ sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], ...extra });
const restaurant = (over = {}) => toRestaurant({
  fssai: '12345678901234', acceptingOrders: true,
  openingHours: { enabled: true, days: days({ mon: [{ open: '12:00', close: '15:00' }, { open: '19:00', close: '23:30' }] }) },
  ...over,
});

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};

describe('restaurant status line', () => {
  it('writes times the way menus do', () => {
    expect(clock12('19:30')).toBe('7:30 PM');
    expect(clock12('12:00')).toBe('12 PM');
    expect(clock12('00:15')).toBe('12:15 AM');
    expect(clock12('nonsense')).toBe('');
  });

  it('open: says when it closes; closed: when it opens', () => {
    expect(restaurantStatus(restaurant(), ist(MON, '13:00'))).toMatchObject({ canOrder: true, text: 'Open now', detail: 'Closes at 3 PM' });
    expect(restaurantStatus(restaurant(), ist(MON, '16:00'))).toMatchObject({ canOrder: false, text: 'Closed now', detail: 'Opens today at 7 PM' });
  });

  it('without an FSSAI number on record, nothing can be ordered', () => {
    expect(restaurantStatus(restaurant({ acceptingOrders: false, fssai: undefined }), ist(MON, '13:00')).canOrder).toBe(false);
  });

  it('a shop is always orderable as far as this goes', () => {
    expect(restaurantStatus(null).canOrder).toBe(true);
    expect(toRestaurant(undefined)).toBe(null);
  });

  it('keeps only sane values from the API', () => {
    expect(toRestaurant({ fssai: '<b>', packagingFee: -5, minOrderValue: 1.5 })).toMatchObject({ fssai: null, packagingFee: 0, minOrderValue: 0, acceptingOrders: false });
  });
});

describe('the menu', () => {
  const categories = [{ categoryId: 'c1', slug: 'starters', name: 'Starters' }, { categoryId: 'c2', slug: 'biryani', name: 'Biryani' }, { categoryId: 'c3', slug: 'empty', name: 'Empty' }];
  const dishes = [
    { productId: 'p1', categoryId: 'c2', name: 'Chicken Biryani' },
    { productId: 'p2', categoryId: 'c1', name: 'Paneer Tikka' },
    { productId: 'p3', name: 'Water bottle' },
  ];

  it('groups dishes in the owner\'s section order, drops empty sections, and keeps the rest', () => {
    const sections = menuSections(categories, dishes);
    expect(sections.map((s) => s.title)).toEqual(['Starters', 'Biryani', 'More dishes']);
    expect(sections.map((s) => s.id)).toEqual(['menu-starters', 'menu-biryani', 'menu-more']);
  });

  it('a menu with no sections is just "Menu"', () => {
    expect(menuSections([], dishes).map((s) => s.title)).toEqual(['Menu']);
  });

  it('offers delivery and takeaway only when the store has both', () => {
    expect(orderTypes({ methods: [{ kind: 'delivery' }, { kind: 'pickup' }] })).toEqual(['delivery', 'pickup']);
    expect(orderTypes({ methods: [{ kind: 'pickup' }] })).toEqual(['pickup']);
  });

  it('remembers delivery or takeaway on this device', () => {
    const storage = memory();
    expect(loadOrderType(storage)).toBe('delivery');
    saveOrderType('pickup', storage);
    expect(loadOrderType(storage)).toBe('pickup');
  });

  it('a dish sold out on a past date is back', () => {
    expect(dishSoldOut({ soldOutOn: '2020-01-01' })).toBe(false);
    expect(dishSoldOut({ soldOut: true })).toBe(true);
  });
});

describe('dish rows', () => {
  it('marks food the Indian way, with a label for screen readers', () => {
    const html = renderToStaticMarkup(<><DietMark diet="veg" /><DietMark diet="nonveg" /><DietMark diet="egg" /><DietMark /></>);
    expect(html).toContain('aria-label="Vegetarian"');
    expect(html).toContain('aria-label="Non-vegetarian"');
    expect(html).toContain('aria-label="Contains egg"');
  });

  it('a sold-out dish says so instead of offering Add', () => {
    const html = renderToStaticMarkup(<ul><DishRow dish={{ productId: 'p1', slug: 'dal', name: 'Dal Tadka', price: 18000, diet: 'veg', soldOut: true }} /></ul>);
    expect(html).toContain('Sold out for today');
    expect(html).not.toContain('<button');
  });

  it('a dish with Half / Full opens its page to choose', () => {
    const html = renderToStaticMarkup(<ul><DishRow dish={{ productId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', slug: 'biryani', name: 'Biryani', price: 18000, hasVariants: true }} /></ul>);
    expect(html).toContain('Options');
    expect(html).toContain('From ');
  });
});

describe('takeaway checkout', () => {
  it('needs only a name and a mobile number', () => {
    expect(validatePickupContact({ fullName: 'Asha Rao', mobile: '98765 43210', instructions: '' })).toMatchObject({ ok: true, address: { fullName: 'Asha Rao', mobile: '9876543210' } });
    const missing = validatePickupContact({ fullName: '', mobile: '12' });
    expect(missing.ok).toBe(false);
    expect(Object.keys(missing.errors)).toEqual(expect.arrayContaining(['fullName', 'mobile']));
  });
});
