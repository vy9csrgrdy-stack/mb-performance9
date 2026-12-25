/*
 * FLIK – SPLETNO PLAČILO
 * Ta modul je NAMENOMA nedokončan: Flik spletnih plačil ni mogoče izvesti brez pogodbe in uradne
 * tehnične dokumentacije ponudnika (npr. Bankart Payment Gateway ali banka trgovca).
 * Ničesar ni izmišljenega. Ko prejmete dokumentacijo in dostopne podatke, dopolnite funkciji
 * start() in verifyWebhook() po navodilih ponudnika (glej README, poglavje "Flik").
 * Dokler FLIK_ENABLED ni "true" IN start() ni implementiran, je Flik na strani prikazan kot "kmalu" in ga ni mogoče izbrati.
 */
const implemented = false; // spremenite v true šele, ko dopolnite start() in verifyWebhook()
const enabled = () => implemented && process.env.FLIK_ENABLED === 'true';

// Mora ustvariti plačilo pri ponudniku in vrniti { redirectUrl, providerRef }.
async function start(/* order, user */) { throw new Error('FLIK_NOT_IMPLEMENTED'); }

// Mora preveriti podpis obvestila ponudnika in vrniti { orderId, paid: true|false, providerRef, amountCents }.
function verifyWebhook(/* rawBody, headers */) { throw new Error('FLIK_NOT_IMPLEMENTED'); }

module.exports = { enabled, start, verifyWebhook };
