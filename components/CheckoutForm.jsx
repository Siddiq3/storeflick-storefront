'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useCart } from './CartProvider.jsx';
import { readInstagramRef } from '@/lib/instagram-attribution.js';
import { readCoupon, useQuote } from './useQuote.js';
import {
  emptyAddress, validateAddress, validatePickupContact, orderBody, idempotencyKeyFor, clearIdempotencyKey, saveUpi, saveAddress, loadAddress, clearAddress, PAYMENT_LABELS,
  deliveryAfterQuote, deliveryAfterOrderError, pricedDeliveryOption,
} from '@/lib/checkout.js';
import { postJson } from '@/lib/client-api.js';
import { toQuoteLines } from '@/lib/cart.js';
import { money } from '@/lib/money.js';
import { useAvailablePaymentMethods } from './PaymentAvailability.jsx';
import { AddressLocationFields } from './AddressLocationFields.jsx';
import { changeAddressField, restoreLocation } from '@/lib/address-locations.js';
import { DeliveryOptions, FreeDeliveryProgress } from './DeliveryOptions.jsx';
import { PriceDetails } from './PriceDetails.jsx';
import { CashIcon, ShieldIcon } from './icons.jsx';
import { loadOrderType, restaurantStatus, saveOrderType } from '@/lib/restaurant.js';

/** Cash on delivery, for an order the customer collects. */
const PICKUP_PAYMENT_LABELS = { COD: { title: 'Pay at pickup', hint: 'Pay in cash when you collect your order.' } };

const FIELD_LABELS = {
  fullName: ['Full name', 'name'], mobile: ['Mobile number', 'tel'], houseNo: ['House / flat number', 'address-line1'],
  street: ['Street', 'address-line2'], area: ['Area', 'address-level3'], landmark: ['Landmark (optional)', 'off'],
  city: ['City', 'address-level2'], district: ['District', 'off'], state: ['State', 'address-level1'], pincode: ['Pincode', 'postal-code'],
};

function Field({ name, values, errors, onChange, inputMode, maxLength }) {
  const [label, autoComplete] = FIELD_LABELS[name];
  const id = `sk-${name}`;
  return (
    <div className="sk-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} value={values[name]} onChange={(e) => onChange(name, e.target.value)} autoComplete={autoComplete}
        inputMode={inputMode} maxLength={maxLength ?? 120} aria-invalid={errors[name] ? 'true' : undefined} aria-describedby={errors[name] ? `${id}-err` : undefined} />
      {errors[name] ? <span className="sk-error" id={`${id}-err`}>{errors[name]}</span> : null}
    </div>
  );
}

export function CheckoutForm({ paymentMethods: initialPaymentMethods, orderingPaused, pausedMessage, restaurant = null }) {
  const paymentMethods = useAvailablePaymentMethods(initialPaymentMethods);
  const router = useRouter();
  const cart = useCart();
  const [values, setValues] = useState(emptyAddress());
  const [errors, setErrors] = useState({});
  const [chosenMethod, setMethod] = useState(paymentMethods[0] ?? '');
  const method = paymentMethods.includes(chosenMethod) ? chosenMethod : (paymentMethods[0] ?? '');
  const [coupon, setCoupon] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState(null);
  const alertRef = useRef(null);
  const [remember, setRemember] = useState(true);
  const [restored, setRestored] = useState(false);
  // Empty until the shopper picks one: the server then prices the store's main method.
  const [deliveryMethodId, setDeliveryMethodId] = useState('');

  useEffect(() => { setCoupon(readCoupon()); }, []);

  // A returning shopper finds their details already filled in (kept on this device only; there is no account).
  useEffect(() => {
    const saved = loadAddress();
    if (saved) { setValues((v) => ({ ...v, ...restoreLocation(saved), instructions: v.instructions })); setRestored(true); }
  }, []);

  const { status, quote, refresh } = useQuote({
    lines: cart.lines, ready: cart.ready, couponCode: coupon, pincode: values.pincode, paymentMethod: method, deliveryMethodId,
  });

  // A method that has gone since the page loaded: the quote fell back to the main one; follow it and say so.
  useEffect(() => {
    const fallback = deliveryAfterQuote(quote);
    if (fallback) {
      setDeliveryMethodId(fallback.methodId);
      setNotice(fallback.notice);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.deliveryMethodUnavailable, quote?.deliveryMethodId]);
  const selectedDelivery = pricedDeliveryOption(quote);
  const pickup = selectedDelivery?.kind === 'pickup';

  // A restaurant: start with what the shopper chose on the menu, delivery or takeaway.
  const [typeApplied, setTypeApplied] = useState(false);
  useEffect(() => {
    if (!restaurant || typeApplied || !quote?.deliveryOptions?.length) return;
    setTypeApplied(true);
    const wanted = loadOrderType();
    const match = quote.deliveryOptions.find((o) => (o.kind === 'pickup') === (wanted === 'pickup') && o.deliverable);
    if (match && match.id !== quote.deliveryMethodId) setDeliveryMethodId(match.id);
  }, [restaurant, typeApplied, quote]);
  const chooseDelivery = (id) => {
    setDeliveryMethodId(id);
    const option = quote?.deliveryOptions?.find((o) => o.id === id);
    if (restaurant && option) saveOrderType(option.kind === 'pickup' ? 'pickup' : 'delivery');
  };

  // Whether the restaurant can take this order now; worked out on the phone, checked again by the server.
  const [kitchen, setKitchen] = useState(() => restaurantStatus(restaurant));
  useEffect(() => {
    if (!restaurant) return undefined;
    const tick = () => setKitchen(restaurantStatus(restaurant));
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, [restaurant]);

  useEffect(() => { if (failure) alertRef.current?.focus(); }, [failure]);

  const change = (name, value) => {
    setValues((v) => changeAddressField(v, name, value));
    setErrors((e) => ({ ...e, [name]: undefined, ...(name === 'state' ? { district: undefined } : {}) }));
  };

  if (!cart.ready) return <div className="sk-skeleton" style={{ height: 200 }} aria-busy="true" aria-label="Loading" />;
  if (cart.lines.length === 0) {
    return <div className="sk-empty" role="status"><p>Your cart is empty.</p><Link className="sk-button" href="/products">Start shopping</Link></div>;
  }
  if (orderingPaused) return <p className="sk-notice" role="status">{pausedMessage || 'This shop is not taking orders right now.'} <Link href="/cart">Back to cart</Link></p>;
  if (paymentMethods.length === 0) return <p className="sk-notice" role="status">This shop has not set up a way to pay yet. Please contact them directly.</p>;

  const problem = quote?.lines?.some((l) => l.issue);

  const submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFailure(null);
    setNotice(null);

    if (!kitchen.canOrder) {
      setFailure({ message: `${kitchen.text}. ${kitchen.detail}` });
      return;
    }
    if (quote?.minimumShortfall > 0) {
      setFailure({ message: `The minimum order for delivery is ${money(quote.minOrderValue)}. Add ${money(quote.minimumShortfall)} more, or choose takeaway.` });
      return;
    }
    const checked = pickup ? validatePickupContact(values) : validateAddress(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFailure({ message: 'Some details need attention. They are marked below.' });
      return;
    }
    if (status !== 'ready' || !quote || problem || quote.deliverable === false) {
      setFailure({ message: quote?.deliverable === false ? (quote.deliveryMessage || 'This shop does not deliver to that pincode.') : 'Please review your cart before placing the order.' });
      return;
    }

    const body = orderBody({
      lines: toQuoteLines(cart.lines), address: checked.address, couponCode: coupon, paymentMethod: method,
      deliveryMethodId: quote.deliveryMethodId, expectedTotal: quote.total,
      instagramRef: readInstagramRef(),
    });
    setSubmitting(true);
    const result = await postJson('/api/orders', body, { 'x-idempotency-key': idempotencyKeyFor(body) });

    if (result.ok) {
      const order = result.data;
      clearIdempotencyKey();
      if (remember) saveAddress(values); else clearAddress();
      if (order.upi) saveUpi(order.trackingToken, order.upi);
      cart.clear();
      router.push(`/order/success?t=${encodeURIComponent(order.trackingToken)}`);
      return;
    }

    setSubmitting(false);
    const methodGone = deliveryAfterOrderError(result);
    if (methodGone) {
      setDeliveryMethodId(methodGone.methodId);
      refresh();
      setNotice(methodGone.notice);
      return;
    }
    if (result.code === 'TOTAL_MISMATCH') {
      refresh();
      setNotice('Prices or delivery changed while you were checking out. Please look at the new total, then place your order again.');
      return;
    }
    const fieldErrors = {};
    for (const d of result.details) {
      const field = String(d.path ?? '').split('.').pop();
      if (field in FIELD_LABELS && !fieldErrors[field]) fieldErrors[field] = d.message;
    }
    if (Object.keys(fieldErrors).length) setErrors(fieldErrors);
    setFailure({ message: result.message });
  };

  return (
    <form onSubmit={submit} noValidate className="sk-two" aria-labelledby="sk-checkout-title">
      <div>
        <h1 id="sk-checkout-title" className="sk-page-title">Checkout</h1>
        {failure ? <p className="sk-alert" role="alert" tabIndex={-1} ref={alertRef}>{failure.message}</p> : null}
        {notice ? <p className="sk-notice" role="status">{notice}</p> : null}

        <section className="sk-panel" aria-labelledby="sk-h-delivery" style={{ marginBottom: 16 }}>
          <h2 id="sk-h-delivery">{pickup ? 'Your details' : 'Delivery details'}</h2>
          {pickup ? <p className="sk-hint" style={{ marginTop: 0 }}>You collect this order from {restaurant ? 'the restaurant' : 'the shop'}, so no address is needed.</p> : null}
          <div className="sk-form-row">
            <Field name="fullName" values={values} errors={errors} onChange={change} maxLength={80} />
            <Field name="mobile" values={values} errors={errors} onChange={change} inputMode="tel" maxLength={17} />
          </div>
          {pickup ? null : (<>
          <div className="sk-form-row">
            <Field name="houseNo" values={values} errors={errors} onChange={change} maxLength={60} />
            <Field name="street" values={values} errors={errors} onChange={change} />
          </div>
          <div className="sk-form-row">
            <Field name="area" values={values} errors={errors} onChange={change} />
            <Field name="landmark" values={values} errors={errors} onChange={change} />
          </div>
          <div className="sk-form-row">
            <Field name="city" values={values} errors={errors} onChange={change} />
            <Field name="pincode" values={values} errors={errors} onChange={change} inputMode="numeric" maxLength={6} />
          </div>
          <AddressLocationFields values={values} errors={errors} onChange={change} />
          </>)}
          <div className="sk-field">
            <label htmlFor="sk-instructions">{pickup ? 'Note for the kitchen (optional)' : 'Delivery instructions (optional)'}</label>
            <textarea id="sk-instructions" rows={2} maxLength={300} value={values.instructions} onChange={(e) => change('instructions', e.target.value)} />
            {errors.instructions ? <span className="sk-error">{errors.instructions}</span> : null}
          </div>
        </section>

        <label className="sk-remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>Save these details on this device for next time</span>
        </label>
        {restored ? (
          <p className="sk-hint" role="status" style={{ marginTop: 0 }}>
            Filled in from your last order on this device.{' '}
            <button type="button" className="sk-link-button" onClick={() => { clearAddress(); setValues(emptyAddress()); setRestored(false); }}>Clear saved details</button>
          </p>
        ) : null}

        {quote?.deliveryOptions?.length > 1 ? (
          <DeliveryOptions options={quote.deliveryOptions} selectedId={quote.deliveryMethodId} onSelect={chooseDelivery} />
        ) : null}

        <fieldset className="sk-panel" style={{ margin: 0 }}>
          <legend className="sk-visually-hidden">Payment method</legend>
          <h2>Payment</h2>
          {paymentMethods.map((m) => (
            <label className="sk-radio" key={m}>
              <input type="radio" name="paymentMethod" value={m} checked={method === m} onChange={() => setMethod(m)} />
              <span className="sk-pay-icon" aria-hidden="true">{m === 'COD' ? <CashIcon /> : <ShieldIcon />}</span>
              <span><strong>{(pickup && PICKUP_PAYMENT_LABELS[m]?.title) || PAYMENT_LABELS[m]?.title || m}</strong><br /><span className="sk-hint">{(pickup && PICKUP_PAYMENT_LABELS[m]?.hint) || PAYMENT_LABELS[m]?.hint}</span></span>
            </label>
          ))}
        </fieldset>
      </div>

      <aside className="sk-panel sk-summary" aria-label="Order summary">
        <h2>Your order</h2>
        {quote ? (
          <>
            <ul className="sk-summary-lines">
              {quote.lines.map((l) => (
                <li key={`${l.productId}:${l.variantId ?? ''}`}>
                  <span>{l.name}{l.variantLabel ? ` (${l.variantLabel})` : ''} <span className="sk-hint">× {l.accepted ?? l.requested}</span></span>
                  <span>{money(l.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <PriceDetails quote={quote} count={quote.lines.reduce((n, l) => n + (l.accepted ?? l.requested ?? 0), 0)} delivery={selectedDelivery} />
            {quote.deliveryEstimate ? <p className="sk-hint">{quote.deliveryEstimate.label}</p> : null}
            {quote.deliverable === false ? <p className="sk-error">{quote.deliveryMessage}</p> : null}
            {quote.minimumShortfall > 0 ? <p className="sk-error">Add {money(quote.minimumShortfall)} more to reach the {money(quote.minOrderValue)} minimum for delivery{quote.deliveryOptions?.some((o) => o.kind === 'pickup') ? ', or choose takeaway' : ''}.</p> : null}
            {restaurant && !kitchen.canOrder ? <p className="sk-error">{kitchen.text}. {kitchen.detail}</p> : null}
            <FreeDeliveryProgress quote={quote} />
          </>
        ) : <div className="sk-skeleton" style={{ height: 160 }} aria-busy="true" />}
        <div className="sk-paybar">
          {quote ? <span className="sk-paybar-total"><strong>{money(quote.total)}</strong><span>{method === 'COD' ? (pickup ? 'Pay when you collect' : 'Pay on delivery') : 'Total'}</span></span> : null}
          <button type="submit" className="sk-button sk-button-block" disabled={submitting || status !== 'ready' || !kitchen.canOrder}>
            {submitting ? 'Placing your order…' : 'Place order'}
          </button>
        </div>
        <p className="sk-hint sk-back"><Link href="/cart">Back to cart</Link></p>
      </aside>
    </form>
  );
}
