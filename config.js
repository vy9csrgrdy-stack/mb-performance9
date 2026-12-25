// Podatki, ki jih lahko urejate. Za družbena omrežja vnesite pravi URL (npr. https://www.instagram.com/...).
module.exports = {
  brand: 'MB Performance',
  slogan: 'Your performance. Your progress.',
  phone: '040 577 400',
  email: 'm2breznik@gmail.com',
  socials: [
    { label: 'Miha Breznik', url: '' },
    { label: 'mihabreznik azerb', url: '' },
    { label: 'Miha Breznik', url: '' },
  ],
  // Preveriti pred objavo!
  flikPhone: '040 577 400',
  qualifications: ['UEFA Fitness B', 'UEFA C', 'AFP Personal Trainer'],
  // Podatki upravljavca za pravne strani – DOPOLNITE
  company: { vat: 'Cene so končne in vsebujejo vse davke, kjer so ti obračunani.', name: 'MB Performance (Miha Breznik)', address: 'Kidričeva cesta 14, 4000 Kranj', taxId: '' },
};

module.exports.legalReady = !JSON.stringify(module.exports.company).includes('[DOPOLNITE');
