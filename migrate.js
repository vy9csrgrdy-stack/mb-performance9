require('dotenv').config();
const fs = require('fs'), path = require('path'), bcrypt = require('bcryptjs');
const db = require('./db');
const seed = [
  ['nutri-1', 'nutrition', '1-dnevni prehranski načrt', 499, ['1-dnevni prehranski načrt'], false],
  ['nutri-7', 'nutrition', '7-dnevni prehranski načrt', 2499, ['7-dnevni prehranski načrt', 'Nakupovalni seznam'], false],
  ...[[1,1499],[2,2799],[3,3999],[4,4999],[5,5999],[6,6899],[7,7699]].map(([n,p]) =>
    [`trening-${n}`, 'training', n === 1 ? '1 trening' : `${n} ${n < 5 ? 'treningi' : 'treningov'}`.replace('2 treningi','2 treninga'), p, [`${n} ${n===1?'trening':'treningov'} na teden`], false]),
  ['start', 'bundle', 'START', 2999, ['3 treningi na teden', '7-dnevni prehranski načrt'], false],
  ['performance', 'bundle', 'PERFORMANCE', 3499, ['4 treningi na teden', '7-dnevni prehranski načrt', 'Nakupovalni seznam', 'Tedenski pregled napredka'], true],
  ['elite', 'bundle', 'ELITE', 3999, ['5 treningov na teden', '7-dnevni prehranski načrt', 'Nakupovalni seznam', 'Tedenski pregled napredka'], false],
];
(async () => {
  await db.q(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  let i = 0;
  for (const [code, cat, name, price, feats, feat] of seed) {
    await db.q(`INSERT INTO products(code,category,name,price_cents,features,featured,sort) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`,
      [code, cat, name, price, JSON.stringify(feats), feat, i++]);
  }
  const { ADMIN_EMAIL: e, ADMIN_PASSWORD: p } = process.env;
  if (e && p) {
    if (p.length < 12) console.warn('ADMIN_PASSWORD mora imeti vsaj 12 znakov – administrator ni bil ustvarjen.');
    else {
      const ex = await db.q('SELECT 1 FROM users WHERE email=$1', [e.toLowerCase()]);
      if (!ex.rowCount) {
        await db.q(`INSERT INTO users(email,name,password_hash,role,consent_at) VALUES($1,'Administrator',$2,'admin',now())`, [e.toLowerCase(), await bcrypt.hash(p, 12)]);
        console.log('Administrator ustvarjen:', e);
      }
    }
  }
  await db.pool.end();
  console.log('Migracija končana.');
})().catch(err => { console.error(err); process.exit(1); });
