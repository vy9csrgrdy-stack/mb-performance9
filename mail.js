const nodemailer = require('nodemailer');
const tx = process.env.SMTP_HOST
  ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 587,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined })
  : null;
async function sendMail({ to, subject, text, replyTo }) {
  if (!tx) { console.log(`[MAIL – SMTP ni nastavljen] Za: ${to}\nZadeva: ${subject}\n${text}\n`); return; }
  await tx.sendMail({ from: process.env.MAIL_FROM, to, subject, text, replyTo });
}
module.exports = { sendMail };
