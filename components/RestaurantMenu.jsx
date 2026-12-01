import { money } from '@/lib/money.js';
import { menuSections, orderTypes, restaurantStatus } from '@/lib/restaurant.js';
import { Banners } from './Banners.jsx';
import { Offers } from './Offers.jsx';
import { EmptyProducts } from './ProductGrid.jsx';
import { DishRow, MenuCartBar, MenuTabs, OpenStatus, OrderTypeSwitch, RestaurantProvider } from './Restaurant.jsx';

/**
 * A restaurant's home page is its menu. The first phone screen answers the three things a hungry person checks —
 * is it open, can it deliver or do I collect, what does it cost — then the sections, as tabs that stay in reach,
 * and every dish with its food mark and one Add button. The owner's colours and font carry it, as on a shop.
 */
export function RestaurantMenu({ store, categories, dishes }) {
  const { restaurant } = store;
  const sections = menuSections(categories, dishes);
  const types = orderTypes(store.delivery);
  const facts = [
    restaurant.minOrderValue ? `Minimum ${money(restaurant.minOrderValue)} for delivery` : null,
    restaurant.packagingFee ? `Packaging ${money(restaurant.packagingFee)} per order` : null,
    store.paymentMethods.includes('COD') ? 'Cash on delivery' : null,
    store.paymentMethods.includes('UPI_MANUAL') ? 'UPI' : null,
  ].filter(Boolean);

  return (
    <RestaurantProvider restaurant={restaurant} initial={restaurantStatus(restaurant)}>
      {store.banners.some((b) => b.imageUrl) ? (
        <div className="sk-intro" data-banner="">
          <Banners banners={store.banners} />
        </div>
      ) : null}

      <header className="sk-rest-head">
        <h1>{store.name}</h1>
        {store.description ? <p className="sk-rest-about">{store.description}</p> : null}
        <OpenStatus />
        <div className="sk-rest-order">
          <OrderTypeSwitch types={types} />
          {facts.length ? <p className="sk-rest-facts">{facts.join(' · ')}</p> : null}
        </div>
      </header>

      {store.orderingPaused ? (
        <p className="sk-notice" role="status">{store.orderingPausedMessage || 'We are not taking orders right now. You can still look at the menu.'}</p>
      ) : null}

      <Offers offers={store.offers} />

      {sections.length ? (
        <>
          <MenuTabs sections={sections} />
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="sk-menu-section" aria-labelledby={`${section.id}-h`}>
              <h2 id={`${section.id}-h`}>{section.title} <span>{section.dishes.length}</span></h2>
              <ul className="sk-dishes">
                {section.dishes.map((dish) => <DishRow key={dish.productId} dish={dish} />)}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <div style={{ marginTop: 40 }}><EmptyProducts message="The menu is being written. Dishes will appear here soon." /></div>
      )}

      <MenuCartBar minOrderValue={restaurant.minOrderValue} />
    </RestaurantProvider>
  );
}
