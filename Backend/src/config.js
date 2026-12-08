const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function int(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
}

const config = {
    isProd,
    port: int(env.PORT, 3000),
    siteUrl: (env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    dbFile: env.DB_FILE || path.join(__dirname, '..', 'data', 'villagegold.db'),
    frontendDir: path.join(__dirname, '..', '..', 'Frontend'),

    // Store rules (₹)
    freeShippingAt: int(env.FREE_SHIPPING_AT, 999),
    shippingFee: int(env.SHIPPING_FEE, 79),
    codEnabled: env.COD_ENABLED !== 'false',
    codFee: int(env.COD_FEE, 0),
    codMaxOrder: int(env.COD_MAX_ORDER, 5000),

    whatsappNumber: env.WHATSAPP_NUMBER || '919876543210',

    // Admin
    adminPassword: env.ADMIN_PASSWORD || '',
    sessionSecret: env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),

    // Razorpay
    razorpay: {
        keyId: env.RAZORPAY_KEY_ID || '',
        keySecret: env.RAZORPAY_KEY_SECRET || '',
        webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || ''
    },

    // Email (optional)
    smtp: {
        host: env.SMTP_HOST || '',
        port: int(env.SMTP_PORT, 587),
        user: env.SMTP_USER || '',
        pass: env.SMTP_PASS || '',
        from: env.MAIL_FROM || 'Village Gold <no-reply@villagegold.com>'
    },
    adminEmail: env.ADMIN_EMAIL || ''
};

config.razorpayEnabled = Boolean(config.razorpay.keyId && config.razorpay.keySecret);

if (isProd) {
    const problems = [];
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) problems.push('SESSION_SECRET (32+ random characters)');
    if (!config.adminPassword || config.adminPassword.length < 10) problems.push('ADMIN_PASSWORD (10+ characters)');
    if (problems.length) {
        console.error('Missing required production settings in .env:\n  - ' + problems.join('\n  - '));
        process.exit(1);
    }
}
if (!env.SESSION_SECRET && !isProd) {
    console.warn('[config] SESSION_SECRET not set: admin logins will reset when the server restarts.');
}

module.exports = config;
