const Stripe = require('stripe');
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const flik = require('./flik');

async function startCard(order, user) {
  if (!stripe) throw new Error('NOT_CONFIGURED');
  const base = process.env.BASE_URL;
  return stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'], // Visa, Mastercard
    customer_email: user.email,
    client_reference_id: String(order.id),
    metadata: { order_id: String(order.id) },
    payment_intent_data: { metadata: { order_id: String(order.id) } },
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: order.amount_cents, product_data: { name: order.product_name } } }],
    success_url: `${base}/placilo/uspeh?order=${order.id}`,
    cancel_url: `${base}/placilo/preklic?order=${order.id}`,
  });
}
module.exports = { stripe, startCard, flik, cardEnabled: () => !!stripe };
