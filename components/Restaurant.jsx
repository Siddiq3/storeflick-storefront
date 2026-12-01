'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useOptionalCart } from './CartProvider.jsx';
import { lineKey } from '@/lib/cart.js';
import { money } from '@/lib/money.js';
import { productPath } from '@/lib/urls.js';
import { dishDiet, dishSoldOut, loadOrderType, restaurantStatus, saveOrderType } from '@/lib/restaurant.js';
import { ArrowIcon, BagIcon } from './icons.jsx';

/**
 * The live parts of a restaurant's menu: whether it can take an order right now, delivery or takeaway, the section
 * tabs, each dish's Add button and the bar that leads to the cart. "Open now" is recomputed every minute on the
 * shopper's phone, starting from the answer the server rendered, so the first paint and hydration agree.
 */

const RestaurantContext = createContext({ canOrder: true });

export function RestaurantProvider({ restaurant, initial, children }) {
  const [status, setStatus] = useState(initial);
  useEffect(() => {
    const tick = () => setStatus(restaurantStatus(restaurant));
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, [restaurant]);
  return <RestaurantContext.Provider value={status}>{children}</RestaurantContext.Provider>;
}

const useRestaurant = () => useContext(RestaurantContext);

/** "Open now · Closes at 11 PM", or why ordering is off. */
export function OpenStatus() {
  const status = useRestaurant();
  if (!status.text) return null;
  return (
    <p className="sk-rest-status" data-tone={status.tone} role="status">
      <span className="sk-rest-dot" aria-hidden="true" />
      <strong>{status.text}</strong>
      {status.detail ? <span>{status.detail}</span> : null}
    </p>
  );
}

/** Delivery or takeaway, chosen once on the menu and carried to checkout. Hidden when the store offers only one. */
export function OrderTypeSwitch({ types }) {
  const [type, setType] = useState('delivery');
  useEffect(() => { setType(loadOrderType()); }, []);
  if (types.length < 2) return null;
  const choose = (next) => { setType(next); saveOrderType(next); window.dispatchEvent(new Event('storeflick:order-type')); };
  return (
    <div className="sk-rest-switch" role="radiogroup" aria-label="How do you want your order?">
      {types.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={type === t} data-on={type === t || undefined} onClick={() => choose(t)}>
          {t === 'pickup' ? 'Takeaway' : 'Delivery'}
        </button>
      ))}
    </div>
  );
}

/**
 * The menu's sections as a row of tabs that stays under the header. The tab for the section being read is marked,
 * and scrolls itself into view in the row, so a long menu always shows where you are.
 */
export function MenuTabs({ sections }) {
  const [active, setActive] = useState(sections[0]?.id);
  const row = useRef(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const seen = new Map();
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = sections.find((s) => seen.get(s.id));
      if (first) setActive(first.id);
    }, { rootMargin: '-120px 0px -55% 0px' });
    for (const s of sections) { const el = document.getElementById(s.id); if (el) observer.observe(el); }
    return () => observer.disconnect();
  }, [sections]);
  // The tabs stop just under the store's sticky header, whatever height its logo and search give it.
  const [top, setTop] = useState(0);
  useEffect(() => {
    const header = document.querySelector('.sk-header');
    if (!header || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setTop(header.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    row.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [active]);
  if (sections.length < 2) return null;
  return (
    <nav className="sk-menu-tabs" aria-label="Menu sections" style={{ top }}>
      <div className="sk-menu-tabs-row" ref={row}>
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} aria-current={active === s.id ? 'true' : undefined}>
            {s.title} <span>{s.dishes.length}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

/** The food mark printed on Indian menus: a square with a dot (veg, egg) or a triangle (non-veg). */
export function DietMark({ diet }) {
  if (!diet) return null;
  const label = { veg: 'Vegetarian', nonveg: 'Non-vegetarian', egg: 'Contains egg' }[diet];
  return (
    <span className="sk-diet" data-diet={diet} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        {diet === 'nonveg' ? <path d="M8 4.2 11.6 11H4.4Z" fill="currentColor" /> : <circle cx="8" cy="8" r="3.4" fill="currentColor" />}
      </svg>
    </span>
  );
}

/**
 * One dish, the way Indian food apps lay it out: the mark, the name and price on the left, the photo on the right
 * with Add sitting on its lower edge. After the first tap Add becomes − count +. A dish with options (Half / Full)
 * opens its page to choose. Sold out for today, or the restaurant closed, and the button says why instead.
 */
export function DishRow({ dish }) {
  const cart = useOptionalCart();
  const { canOrder } = useRestaurant();
  const soldOut = dishSoldOut(dish);
  const key = lineKey({ productId: dish.productId, variantId: null });
  const inCart = cart?.lines.find((l) => lineKey(l) === key)?.quantity ?? 0;
  const diet = dishDiet(dish);

  const add = () => cart?.add({
    productId: dish.productId, variantId: null, quantity: 1, name: dish.name, slug: dish.slug, imageUrl: dish.imageUrl, unitPrice: dish.price,
  });
  const step = (by) => (inCart + by <= 0 ? cart.remove(key) : cart.setQuantity(key, inCart + by));

  let action;
  if (soldOut) action = <span className="sk-dish-add" data-off="">Sold out</span>;
  else if (!canOrder) action = <span className="sk-dish-add" data-off="">Add</span>;
  else if (dish.hasVariants) action = <Link className="sk-dish-add" href={productPath(dish)} prefetch={false}>Add<small>Options</small></Link>;
  else if (inCart > 0) {
    action = (
      <span className="sk-dish-add sk-dish-step" role="group" aria-label={`${dish.name} in your order`}>
        <button type="button" onClick={() => step(-1)} aria-label={`One less ${dish.name}`}>−</button>
        <span aria-live="polite">{inCart}</span>
        <button type="button" onClick={() => step(1)} aria-label={`One more ${dish.name}`}>+</button>
      </span>
    );
  } else action = <button type="button" className="sk-dish-add" onClick={add} aria-label={`Add ${dish.name}`}>Add</button>;

  return (
    <li className="sk-dish" data-soldout={soldOut || undefined}>
      <div className="sk-dish-text">
        <DietMark diet={diet} />
        <Link href={productPath(dish)} prefetch={false} className="sk-dish-name">{dish.name}</Link>
        <span className="sk-dish-price">
          {dish.hasVariants ? 'From ' : ''}{money(dish.price)}
          {dish.mrp > dish.price ? <s>{money(dish.mrp)}</s> : null}
        </span>
        {dish.summary ? <p className="sk-dish-summary">{dish.summary}</p> : null}
        {soldOut ? <span className="sk-dish-note">Sold out for today</span> : null}
      </div>
      <div className="sk-dish-side" data-photo={dish.imageUrl ? '' : undefined}>
        {dish.imageUrl
          ? <img src={dish.thumbUrl ?? dish.imageUrl} alt="" width="240" height="240" loading="lazy" decoding="async" />
          : null}
        {action}
      </div>
    </li>
  );
}

/** Pinned to the phone's foot once anything is in the order: how many, how much, and the way to the cart. */
export function MenuCartBar({ minOrderValue = 0 }) {
  const cart = useOptionalCart();
  const { canOrder } = useRestaurant();
  const [type, setType] = useState('delivery');
  // Takeaway is never held to the delivery minimum; follow the switch above as the shopper changes it.
  useEffect(() => {
    const read = () => setType(loadOrderType());
    read();
    window.addEventListener('storeflick:order-type', read);
    return () => window.removeEventListener('storeflick:order-type', read);
  }, []);
  if (!cart?.ready || cart.count === 0) return null;
  const preview = cart.lines.reduce((sum, l) => sum + (l.unitPrice ?? 0) * l.quantity, 0);
  const short = type === 'delivery' && minOrderValue > preview ? minOrderValue - preview : 0;
  return (
    <div className="sk-menu-bar" role="region" aria-label="Your order">
      <div className="sk-menu-bar-inner">
        <span className="sk-menu-bar-sum">
          <strong>{cart.count} {cart.count === 1 ? 'item' : 'items'} · {money(preview)}</strong>
          <span>{!canOrder ? 'Ordering opens when the restaurant does' : short ? `Add ${money(short)} more for delivery` : 'Plus delivery & packaging'}</span>
        </span>
        <Link className="sk-button" href="/cart" prefetch={false}><BagIcon /> View cart <ArrowIcon /></Link>
      </div>
    </div>
  );
}
