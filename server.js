require('dotenv').config();
const express = require('express'), path = require('path'), crypto = require('crypto');
const helmet = require('helmet'), session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit'), bcrypt = require('bcryptjs');
const db = require('./db'), { sendMail } = require('./mail'), pay = require('./payments');
const cfg = require('./config'), questions = require('./questions');

const prod = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET) { console.error('Manjka SESSION_SECRET'); process.exit(1); }
if (!process.env.BASE_URL) { console.error('Manjka BASE_URL'); process.exit(1); }

const app = express();
app.set('view engine', 'ejs');
app.set('views', __dirname);
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { useDefaults: true, directives: {
  'script-src': ["'self'"], 'style-src': ["'self'", 'https://fonts.googleapis.com'],
  'style-src-attr': ["'none'"], 'font-src': ['https://fonts.gstatic.com'],
  'form-action': ["'self'", 'https://checkout.stripe.com'], 'img-src': ["'self'", 'data:'] } } }));

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const eur = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
const flash = (req, type, msg) => { req.session.flash = { type, msg }; };
const emailOk = e => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------- Stripe webhook (surovo telo, pred json parserjem) ---------- */
async function markPaid(orderId, amount, ref, paymentId) {
  const r = await db.q(`UPDATE orders SET status='paid', paid_at=now(), provider_ref=COALESCE($3,provider_ref), provider_payment_id=COALESCE($4,provider_payment_id)
    WHERE id=$1 AND amount_cents=$2 AND status IN ('pending','failed')`, [orderId, amount, ref, paymentId]);
  if (!r.rowCount) console.warn('Plačilo ni bilo uporabljeno (znesek/status ne ustreza), naročilo', orderId);
}
app.post('/webhook/stripe', express.raw({ type: 'application/json' }), wrap(async (req, res) => {
  if (!pay.stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(501).send('Stripe ni nastavljen');
  let ev;
  try { ev = pay.stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); }
  catch (e) { return res.status(400).send('Neveljaven podpis'); }
  const o = ev.data.object;
  if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
    if (o.payment_status === 'paid') await markPaid(+o.metadata.order_id, o.amount_total, o.id, o.payment_intent);
  } else if (ev.type === 'checkout.session.async_payment_failed' || ev.type === 'checkout.session.expired') {
    await db.q(`UPDATE orders SET status='failed' WHERE id=$1 AND status='pending'`, [+o.metadata.order_id]);
  } else if (ev.type === 'charge.refunded' && o.payment_intent) {
    await db.q(`UPDATE orders SET status='refunded' WHERE provider_payment_id=$1`, [o.payment_intent]);
  }
  res.json({ received: true });
}));
app.post('/webhook/flik', express.raw({ type: '*/*' }), wrap(async (req, res) => {
  if (!pay.flik.enabled()) return res.status(501).send('Flik ni aktiviran');
  let r;
  try { r = pay.flik.verifyWebhook(req.body, req.headers); } catch (e) { return res.status(400).send('Neveljavno obvestilo'); }
  if (r.paid) await markPaid(r.orderId, r.amountCents, r.providerRef, null);
  else await db.q(`UPDATE orders SET status='failed' WHERE id=$1 AND status='pending'`, [r.orderId]);
  res.json({ received: true });
}));

app.get('/healthz', (req, res) => res.send('ok'));
app.get('/style.css', (req, res) => res.sendFile(path.join(__dirname, 'style.css')));
app.get('/app.js', (req, res) => res.sendFile(path.join(__dirname, 'app.js')));
app.get('/trener.jpg', (req, res) => res.sendFile(path.join(__dirname, 'trener.jpg')));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(session({
  store: new PgStore({ pool: db.pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false, name: 'mbp.sid',
  cookie: { httpOnly: true, sameSite: 'lax', secure: prod, maxAge: 1000 * 60 * 60 * 24 * 14 },
}));
app.use(wrap(async (req, res, next) => {
  res.locals.user = null;
  if (req.session.uid) {
    const r = await db.q('SELECT id,email,name,role FROM users WHERE id=$1 AND deleted=false', [req.session.uid]);
    if (r.rows[0]) res.locals.user = r.rows[0]; else delete req.session.uid;
  }
  req.user = res.locals.user;
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  Object.assign(res.locals, { csrf: req.session.csrf, flash: req.session.flash || null, eur, cfg, path: req.path, title: cfg.brand });
  delete req.session.flash;
  next();
}));
app.use((req, res, next) => {
  if (req.method === 'POST' && (!req.body || req.body._csrf !== req.session.csrf))
    return res.status(403).render('error', { title: 'Napaka', msg: 'Seja je potekla. Osvežite stran in poskusite znova.' });
  next();
});

const requireLogin = (req, res, next) => req.user ? next() : (flash(req, 'err', 'Za nadaljevanje se prijavite.'), req.session.next = req.originalUrl, res.redirect('/prijava'));
const requireAdmin = (req, res, next) => (req.user && req.user.role === 'admin') ? next() : res.status(404).render('error', { title: '404', msg: 'Stran ne obstaja.' });
const loginUser = (req, uid) => new Promise((ok, no) => req.session.regenerate(e => { if (e) return no(e); req.session.uid = uid; ok(); }));
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false });

/* ---------- Javne strani ---------- */
const products = () => db.q('SELECT * FROM products WHERE active ORDER BY sort');
app.get('/', wrap(async (req, res) => res.render('home', { products: (await products()).rows })));
app.get('/paketi', wrap(async (req, res) => res.render('packages', { title: 'Paketi in cenik', products: (await products()).rows })));
app.get('/kontakt', (req, res) => res.render('contact', { title: 'Kontakt' }));
app.post('/kontakt', authLimit, wrap(async (req, res) => {
  const name = str(req.body.name, 100), email = str(req.body.email, 200), message = str(req.body.message, 3000);
  if (!name || !emailOk(email) || message.length < 5 || !req.body.consent) { flash(req, 'err', 'Izpolnite vsa polja in potrdite soglasje.'); return res.redirect('/kontakt'); }
  await db.q('INSERT INTO contact_messages(name,email,message) VALUES($1,$2,$3)', [name, email, message]);
  sendMail({ to: process.env.CONTACT_TO || cfg.email, subject: 'MB Performance – novo sporočilo', text: `${name} <${email}>\n\n${message}`, replyTo: email }).catch(console.error);
  flash(req, 'ok', 'Sporočilo je poslano. Odgovorili vam bomo čim prej.'); res.redirect('/kontakt');
}));
for (const p of ['zasebnost', 'pogoji', 'piskotki']) app.get('/' + p, (req, res) => res.render('legal', { page: p, title: { zasebnost: 'Politika zasebnosti', pogoji: 'Pogoji poslovanja', piskotki: 'Piškotki' }[p] }));

/* ---------- Registracija, prijava ---------- */
app.get('/registracija', (req, res) => res.render('register', { title: 'Registracija' }));
app.post('/registracija', authLimit, wrap(async (req, res) => {
  const name = str(req.body.name, 100), email = str(req.body.email, 200).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : '';
  if (!name || !emailOk(email)) { flash(req, 'err', 'Vnesite ime in veljaven e-naslov.'); return res.redirect('/registracija'); }
  if (pw.length < 10 || pw.length > 200) { flash(req, 'err', 'Geslo mora imeti vsaj 10 znakov.'); return res.redirect('/registracija'); }
  if (!req.body.consent) { flash(req, 'err', 'Za registracijo morate sprejeti pogoje in politiko zasebnosti.'); return res.redirect('/registracija'); }
  try {
    const r = await db.q('INSERT INTO users(email,name,password_hash,consent_at) VALUES($1,$2,$3,now()) RETURNING id', [email, name, await bcrypt.hash(pw, 12)]);
    await loginUser(req, r.rows[0].id);
    flash(req, 'ok', 'Dobrodošli! Izpolnite še vprašalnik.'); res.redirect('/vprasalnik');
  } catch (e) {
    if (e.code === '23505') { flash(req, 'err', 'Račun s tem e-naslovom že obstaja.'); return res.redirect('/registracija'); }
    throw e;
  }
}));
app.get('/prijava', (req, res) => res.render('login', { title: 'Prijava' }));
app.post('/prijava', authLimit, wrap(async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : '';
  const r = await db.q('SELECT id,password_hash,role FROM users WHERE email=$1 AND deleted=false', [email]);
  const u = r.rows[0];
  const ok = u ? await bcrypt.compare(pw, u.password_hash) : (await bcrypt.compare(pw, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi'), false);
  if (!ok) { flash(req, 'err', 'Napačen e-naslov ali geslo.'); return res.redirect('/prijava'); }
  const next = req.session.next; await loginUser(req, u.id);
  res.redirect(u.role === 'admin' ? '/admin' : (next && next.startsWith('/') && !next.startsWith('//') ? next : '/racun'));
}));
app.post('/odjava', (req, res) => req.session.destroy(() => res.redirect('/')));
app.get('/pozabljeno-geslo', (req, res) => res.render('forgot', { title: 'Pozabljeno geslo' }));
app.post('/pozabljeno-geslo', authLimit, wrap(async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase();
  const r = await db.q('SELECT id FROM users WHERE email=$1 AND deleted=false', [email]);
  if (r.rows[0]) {
    const token = crypto.randomBytes(32).toString('hex');
    await db.q(`INSERT INTO reset_tokens(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`, [crypto.createHash('sha256').update(token).digest('hex'), r.rows[0].id]);
    sendMail({ to: email, subject: 'MB Performance – ponastavitev gesla', text: `Za ponastavitev gesla odprite (veljavno 1 uro):\n${process.env.BASE_URL}/ponastavi-geslo/${token}\n\nČe tega niste zahtevali, sporočila ne upoštevajte.` }).catch(console.error);
  }
  flash(req, 'ok', 'Če račun obstaja, smo na e-naslov poslali povezavo za ponastavitev.'); res.redirect('/prijava');
}));
const tokenRow = t => db.q('SELECT user_id FROM reset_tokens WHERE token_hash=$1 AND expires_at>now()', [crypto.createHash('sha256').update(String(t)).digest('hex')]);
app.get('/ponastavi-geslo/:t', wrap(async (req, res) => {
  if (!(await tokenRow(req.params.t)).rowCount) { flash(req, 'err', 'Povezava je neveljavna ali potekla.'); return res.redirect('/pozabljeno-geslo'); }
  res.render('reset', { title: 'Novo geslo', token: req.params.t });
}));
app.post('/ponastavi-geslo/:t', authLimit, wrap(async (req, res) => {
  const r = await tokenRow(req.params.t), pw = typeof req.body.password === 'string' ? req.body.password : '';
  if (!r.rowCount) { flash(req, 'err', 'Povezava je neveljavna ali potekla.'); return res.redirect('/pozabljeno-geslo'); }
  if (pw.length < 10) { flash(req, 'err', 'Geslo mora imeti vsaj 10 znakov.'); return res.redirect('/ponastavi-geslo/' + req.params.t); }
  await db.q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(pw, 12), r.rows[0].user_id]);
  await db.q('DELETE FROM reset_tokens WHERE user_id=$1', [r.rows[0].user_id]);
  flash(req, 'ok', 'Geslo je spremenjeno. Prijavite se.'); res.redirect('/prijava');
}));

/* ---------- Profil in vprašalnik ---------- */
app.get('/profil', requireLogin, (req, res) => res.render('profile', { title: 'Moj profil' }));
app.post('/profil', requireLogin, wrap(async (req, res) => {
  const name = str(req.body.name, 100), email = str(req.body.email, 200).toLowerCase();
  if (!name || !emailOk(email)) { flash(req, 'err', 'Neveljavni podatki.'); return res.redirect('/profil'); }
  try {
    await db.q('UPDATE users SET name=$1,email=$2 WHERE id=$3', [name, email, req.user.id]);
    const pw = req.body.password;
    if (pw) { if (pw.length < 10) { flash(req, 'err', 'Geslo mora imeti vsaj 10 znakov.'); return res.redirect('/profil'); } await db.q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(pw, 12), req.user.id]); }
    flash(req, 'ok', 'Profil shranjen.');
  } catch (e) { if (e.code === '23505') flash(req, 'err', 'E-naslov je že v uporabi.'); else throw e; }
  res.redirect('/profil');
}));
app.post('/profil/izbris', requireLogin, wrap(async (req, res) => {
  if (req.user.role === 'admin') { flash(req, 'err', 'Administratorskega računa ni mogoče izbrisati tukaj.'); return res.redirect('/profil'); }
  const id = req.user.id; // osebni podatki se izbrišejo; naročila se zaradi računovodskih obveznosti ohranijo brez osebnih podatkov
  await db.q('DELETE FROM questionnaires WHERE user_id=$1', [id]); await db.q('DELETE FROM feedback WHERE user_id=$1', [id]);
  await db.q('DELETE FROM plans WHERE user_id=$1', [id]);
  await db.q(`UPDATE users SET deleted=true,name='Izbrisan uporabnik',email=$2,password_hash='x' WHERE id=$1`, [id, `izbrisan-${id}@invalid.local`]);
  req.session.destroy(() => res.redirect('/'));
}));
const answers = body => {
  const out = {}, errors = [];
  for (const s of questions) for (const f of s.fields) {
    const v = str(body[f.name], f.type === 'textarea' ? 1000 : 200);
    if (f.required && !v) errors.push(f.label);
    if (v && f.type === 'select' && !f.options.includes(v)) errors.push(f.label);
    if (v && f.type === 'number' && (isNaN(+v) || +v < f.min || +v > f.max)) errors.push(f.label);
    out[f.name] = v;
  }
  return { out, errors };
};
app.get('/vprasalnik', requireLogin, wrap(async (req, res) => {
  const r = await db.q('SELECT data FROM questionnaires WHERE user_id=$1', [req.user.id]);
  res.render('questionnaire', { title: 'Vprašalnik', questions, data: r.rows[0] ? r.rows[0].data : {}, hasConsent: !!r.rowCount });
}));
app.post('/vprasalnik', requireLogin, wrap(async (req, res) => {
  const { out, errors } = answers(req.body);
  const existing = await db.q('SELECT 1 FROM questionnaires WHERE user_id=$1', [req.user.id]);
  if (!existing.rowCount && !req.body.health_consent) errors.push('Izrecno soglasje za obdelavo podatkov o zdravju');
  if (errors.length) { flash(req, 'err', 'Preverite polja: ' + errors.join(', ')); return res.redirect('/vprasalnik'); }
  await db.q(`INSERT INTO questionnaires(user_id,data,health_consent_at) VALUES($1,$2,now())
    ON CONFLICT (user_id) DO UPDATE SET data=$2, updated_at=now()`, [req.user.id, out]);
  flash(req, 'ok', 'Vprašalnik shranjen.');
  const next = req.session.next; delete req.session.next;
  res.redirect(next && next.startsWith('/naroci/') ? next : '/racun');
}));

/* ---------- Naročanje ---------- */
const productByCode = async code => (await db.q('SELECT * FROM products WHERE code=$1 AND active', [code])).rows[0];
app.get('/naroci/:code', requireLogin, wrap(async (req, res) => {
  const p = await productByCode(req.params.code);
  if (!p) return res.status(404).render('error', { title: '404', msg: 'Paket ne obstaja.' });
  if (!(await db.q('SELECT 1 FROM questionnaires WHERE user_id=$1', [req.user.id])).rowCount) {
    req.session.next = req.originalUrl; flash(req, 'err', 'Pred naročilom izpolnite vprašalnik.'); return res.redirect('/vprasalnik');
  }
  res.render('order', { title: 'Naročilo', p, cardOk: pay.cardEnabled(), flikOk: pay.flik.enabled() });
}));
app.post('/naroci/:code', requireLogin, wrap(async (req, res) => {
  const p = await productByCode(req.params.code), method = req.body.method;
  if (!p || !['card', 'flik', 'flik_phone'].includes(method) || !req.body.terms) { flash(req, 'err', 'Izberite način plačila in potrdite pogoje.'); return res.redirect('/naroci/' + req.params.code); }
  if ((method === 'card' && !pay.cardEnabled()) || (method === 'flik' && !pay.flik.enabled())) { flash(req, 'err', 'Ta način plačila še ni na voljo.'); return res.redirect('/naroci/' + req.params.code); }
  const o = (await db.q('INSERT INTO orders(user_id,product_id,product_name,amount_cents,provider) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.user.id, p.id, p.name, p.price_cents, method])).rows[0];
  if (method === 'flik_phone') { await db.q('UPDATE orders SET provider_ref=$1 WHERE id=$2', ['MB-' + o.id, o.id]); return res.redirect(303, '/placilo/flik?order=' + o.id); }
  try {
    if (method === 'card') { const s = await pay.startCard(o, req.user); await db.q('UPDATE orders SET provider_ref=$1 WHERE id=$2', [s.id, o.id]); return res.redirect(303, s.url); }
    const f = await pay.flik.start(o, req.user); await db.q('UPDATE orders SET provider_ref=$1 WHERE id=$2', [f.providerRef, o.id]); return res.redirect(303, f.redirectUrl);
  } catch (e) {
    console.error(e); await db.q(`UPDATE orders SET status='failed' WHERE id=$1`, [o.id]);
    flash(req, 'err', 'Plačila ni bilo mogoče začeti. Poskusite znova ali nas kontaktirajte.'); res.redirect('/naroci/' + p.code);
  }
}));
app.get('/placilo/uspeh', requireLogin, wrap(async (req, res) => {
  const o = (await db.q('SELECT id,status FROM orders WHERE id=$1 AND user_id=$2', [+req.query.order || 0, req.user.id])).rows[0];
  res.render('payment_result', { title: 'Plačilo', o, ok: true });
}));
app.get('/placilo/flik', requireLogin, wrap(async (req, res) => {
  const o = (await db.q(`SELECT * FROM orders WHERE id=$1 AND user_id=$2 AND provider='flik_phone'`, [+req.query.order || 0, req.user.id])).rows[0];
  if (!o) return res.redirect('/racun');
  res.render('flik_phone', { title: 'Plačilo s Flikom', o });
}));
app.get('/placilo/preklic', requireLogin, (req, res) => res.render('payment_result', { title: 'Plačilo', o: null, ok: false }));

/* ---------- Uporabniški dashboard ---------- */
app.get('/racun', requireLogin, wrap(async (req, res) => {
  const id = req.user.id;
  const [orders, plans, fb, q] = await Promise.all([
    db.q('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC', [id]),
    db.q('SELECT id,type,title,schedule,updated_at FROM plans WHERE user_id=$1 AND approved ORDER BY updated_at DESC', [id]),
    db.q('SELECT * FROM feedback WHERE user_id=$1 ORDER BY created_at DESC LIMIT 12', [id]),
    db.q('SELECT 1 FROM questionnaires WHERE user_id=$1', [id]),
  ]);
  res.render('dashboard', { title: 'Moj račun', orders: orders.rows, plans: plans.rows, feedback: fb.rows, hasQ: q.rowCount > 0 });
}));
app.get('/racun/nacrt/:id', requireLogin, wrap(async (req, res) => {
  const p = (await db.q('SELECT * FROM plans WHERE id=$1 AND user_id=$2 AND approved', [+req.params.id || 0, req.user.id])).rows[0];
  if (!p) return res.status(404).render('error', { title: '404', msg: 'Načrt ne obstaja.' });
  const items = (await db.q('SELECT * FROM shopping_items WHERE plan_id=$1 AND user_id=$2 ORDER BY category,id', [p.id, req.user.id])).rows;
  const groups = {}; items.forEach(i => (groups[i.category] = groups[i.category] || []).push(i));
  res.render('plan', { title: p.title, p, groups });
}));
app.post('/racun/nakup/:id', requireLogin, wrap(async (req, res) => {
  const r = await db.q('UPDATE shopping_items SET checked=NOT checked WHERE id=$1 AND user_id=$2 RETURNING plan_id', [+req.params.id || 0, req.user.id]);
  res.redirect(r.rows[0] ? '/racun/nacrt/' + r.rows[0].plan_id : '/racun');
}));
const hasPaid = async uid => (await db.q(`SELECT 1 FROM orders WHERE user_id=$1 AND status='paid'`, [uid])).rowCount > 0;
app.get('/racun/povratna', requireLogin, wrap(async (req, res) => {
  if (!(await hasPaid(req.user.id))) { flash(req, 'err', 'Povratne informacije so na voljo po plačanem naročilu.'); return res.redirect('/racun'); }
  res.render('feedback', { title: 'Tedenska povratna informacija' });
}));
app.post('/racun/povratna', requireLogin, wrap(async (req, res) => {
  if (!(await hasPaid(req.user.id))) return res.redirect('/racun');
  const b = req.body, data = { difficulty: str(b.difficulty, 20), completed: str(b.completed, 50), feeling: str(b.feeling, 1000), change: str(b.change, 1000), exercises: str(b.exercises, 1000), meals: str(b.meals, 1000) };
  if (!data.difficulty || !data.completed) { flash(req, 'err', 'Izpolnite obvezna polja.'); return res.redirect('/racun/povratna'); }
  await db.q('INSERT INTO feedback(user_id,data) VALUES($1,$2)', [req.user.id, data]);
  flash(req, 'ok', 'Hvala! Trener bo pregledal povratno informacijo.'); res.redirect('/racun');
}));

/* ---------- Administracija ---------- */
const admin = express.Router(); admin.use(requireAdmin);
admin.get('/', wrap(async (req, res) => {
  const c = async t => (await db.q(`SELECT count(*)::int n FROM ${t}`)).rows[0].n;
  res.render('admin_index', { title: 'Administracija', n: { users: await c(`users WHERE role='customer' AND NOT deleted`), orders: await c('orders'), paid: await c(`orders WHERE status='paid'`), fb: await c('feedback'), msgs: await c('contact_messages') } });
}));
admin.get('/uporabniki', wrap(async (req, res) => res.render('admin_users', { title: 'Stranke', rows: (await db.q(`SELECT id,name,email,created_at FROM users WHERE role='customer' AND NOT deleted ORDER BY id DESC`)).rows })));
admin.get('/uporabnik/:id', wrap(async (req, res) => {
  const id = +req.params.id || 0, u = (await db.q('SELECT id,name,email,created_at FROM users WHERE id=$1', [id])).rows[0];
  if (!u) return res.redirect('/admin/uporabniki');
  const g = t => db.q(t, [id]);
  res.render('admin_user', { title: u.name, u, questions,
    q: (await g('SELECT data FROM questionnaires WHERE user_id=$1')).rows[0],
    orders: (await g('SELECT * FROM orders WHERE user_id=$1 ORDER BY id DESC')).rows,
    plans: (await g('SELECT id,title,type,approved FROM plans WHERE user_id=$1 ORDER BY id DESC')).rows,
    fb: (await g('SELECT * FROM feedback WHERE user_id=$1 ORDER BY id DESC')).rows });
}));
admin.get('/narocila', wrap(async (req, res) => res.render('admin_orders', { title: 'Naročila', rows: (await db.q('SELECT o.*,u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 300')).rows })));
admin.post('/narocila/:id/status', wrap(async (req, res) => {
  if (['novo', 'v pripravi', 'dostavljeno'].includes(req.body.fulfillment)) await db.q('UPDATE orders SET fulfillment=$1 WHERE id=$2', [req.body.fulfillment, +req.params.id || 0]);
  res.redirect('/admin/narocila');
}));
admin.post('/narocila/:id/vracilo', wrap(async (req, res) => {
  const o = (await db.q(`SELECT * FROM orders WHERE id=$1 AND status='paid'`, [+req.params.id || 0])).rows[0];
  if (!o || o.provider !== 'card' || !o.provider_payment_id || !pay.stripe) flash(req, 'err', 'Vračila za to naročilo ni mogoče izvesti tukaj.');
  else { try { await pay.stripe.refunds.create({ payment_intent: o.provider_payment_id }); await db.q(`UPDATE orders SET status='refunded' WHERE id=$1`, [o.id]); flash(req, 'ok', 'Vračilo izvedeno.'); } catch (e) { console.error(e); flash(req, 'err', 'Vračilo ni uspelo: ' + e.message); } }
  res.redirect('/admin/narocila');
}));
admin.post('/narocila/:id/potrdi', wrap(async (req, res) => {
  const r = await db.q(`UPDATE orders SET status='paid', paid_at=now() WHERE id=$1 AND provider='flik_phone' AND status='pending'`, [+req.params.id || 0]);
  flash(req, r.rowCount ? 'ok' : 'err', r.rowCount ? 'Plačilo potrjeno. Stranka je obveščena v svojem računu.' : 'Naročila ni bilo mogoče potrditi.');
  res.redirect('/admin/narocila');
}));
admin.get('/paketi', wrap(async (req, res) => res.render('admin_products', { title: 'Paketi in cene', rows: (await db.q('SELECT * FROM products ORDER BY sort')).rows })));
admin.post('/paketi/:id', wrap(async (req, res) => {
  const price = Math.round(parseFloat(String(req.body.price).replace(',', '.')) * 100);
  if (!str(req.body.name, 100) || isNaN(price) || price < 0) { flash(req, 'err', 'Neveljaven vnos.'); return res.redirect('/admin/paketi'); }
  const feats = str(req.body.features, 1000).split('\n').map(s => s.trim()).filter(Boolean);
  await db.q('UPDATE products SET name=$1,price_cents=$2,features=$3,active=$4,featured=$5 WHERE id=$6', [str(req.body.name, 100), price, JSON.stringify(feats), !!req.body.active, !!req.body.featured, +req.params.id || 0]);
  flash(req, 'ok', 'Shranjeno.'); res.redirect('/admin/paketi');
}));
admin.get('/nacrti', wrap(async (req, res) => res.render('admin_plans', { title: 'Načrti', rows: (await db.q('SELECT p.id,p.title,p.type,p.approved,u.email FROM plans p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 300')).rows })));
const planForm = wrap(async (req, res) => {
  const plan = req.params.id ? (await db.q('SELECT * FROM plans WHERE id=$1', [+req.params.id])).rows[0] : null;
  const uid = plan ? plan.user_id : +req.query.user || 0;
  const users = (await db.q(`SELECT id,name,email FROM users WHERE role='customer' AND NOT deleted ORDER BY name`)).rows;
  const orders = uid ? (await db.q(`SELECT id,product_name FROM orders WHERE user_id=$1 AND status='paid' ORDER BY id DESC`, [uid])).rows : [];
  let shopping = '';
  if (plan) shopping = (await db.q('SELECT category,name FROM shopping_items WHERE plan_id=$1 ORDER BY id', [plan.id])).rows.map(r => `${r.category} | ${r.name}`).join('\n');
  res.render('admin_plan_form', { title: plan ? 'Uredi načrt' : 'Nov načrt', plan, users, orders, uid, shopping });
});
admin.get('/nacrti/nov', planForm); admin.get('/nacrti/:id', planForm);
admin.post('/nacrti', wrap(async (req, res) => {
  const b = req.body, uid = +b.user_id || 0, type = ['training', 'nutrition'].includes(b.type) ? b.type : 'training', title = str(b.title, 200);
  if (!uid || !title) { flash(req, 'err', 'Izberite stranko in vnesite naslov.'); return res.redirect('/admin/nacrti/nov'); }
  const vals = [uid, +b.order_id || null, type, title, str(b.content, 50000), str(b.schedule, 2000), !!b.approved];
  let id = +b.id || 0;
  if (id) await db.q('UPDATE plans SET user_id=$1,order_id=$2,type=$3,title=$4,content=$5,schedule=$6,approved=$7,updated_at=now() WHERE id=$8', [...vals, id]);
  else id = (await db.q('INSERT INTO plans(user_id,order_id,type,title,content,schedule,approved) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', vals)).rows[0].id;
  const old = (await db.q('SELECT category,name,checked FROM shopping_items WHERE plan_id=$1', [id])).rows;
  await db.q('DELETE FROM shopping_items WHERE plan_id=$1', [id]);
  for (const line of str(b.shopping, 10000).split('\n')) {
    const [cat, ...rest] = line.split('|'), name = rest.join('|').trim();
    if (cat && name) await db.q('INSERT INTO shopping_items(plan_id,user_id,category,name,checked) VALUES($1,$2,$3,$4,$5)', [id, uid, cat.trim().slice(0, 60), name.slice(0, 200), old.some(o => o.category === cat.trim() && o.name === name && o.checked)]);
  }
  flash(req, 'ok', 'Načrt shranjen' + (vals[6] ? ' in objavljen stranki.' : ' (osnutek – stranka ga ne vidi).')); res.redirect('/admin/nacrti');
}));
admin.post('/nacrti/:id/izbris', wrap(async (req, res) => { await db.q('DELETE FROM plans WHERE id=$1', [+req.params.id || 0]); res.redirect('/admin/nacrti'); }));
admin.get('/povratne', wrap(async (req, res) => res.render('admin_feedback', { title: 'Povratne informacije', rows: (await db.q('SELECT f.*,u.name,u.email FROM feedback f JOIN users u ON u.id=f.user_id ORDER BY f.id DESC LIMIT 200')).rows })));
admin.get('/sporocila', wrap(async (req, res) => res.render('admin_messages', { title: 'Sporočila', rows: (await db.q('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 200')).rows })));
app.use('/admin', admin);

app.use((req, res) => res.status(404).render('error', { title: '404', msg: 'Stran ne obstaja.' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).render('error', { title: 'Napaka', msg: 'Prišlo je do napake. Poskusite znova.' }); });
app.listen(process.env.PORT || 3000, () => console.log('MB Performance teče na portu', process.env.PORT || 3000));
