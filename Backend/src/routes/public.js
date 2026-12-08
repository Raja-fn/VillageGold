const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { db } = require('../db');
const { listProducts } = require('../services/catalog');
const { quote } = require('../services/pricing');
const orders = require('../services/orders');
const razorpay = require('../lib/razorpay');
const mailer = require('../lib/mailer');
const { HttpError, INDIAN_STATES, clean, normalisePhone, isEmail, validateCustomer } = require('../lib/validate');

const router = express.Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const orderLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes and try again.' } });
const formLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many submissions. Please try again later.' } });
const lookupLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many lookups. Please wait a few minutes.' } });

router.get('/config', (req, res) => {
    res.json({
        freeShippingAt: config.freeShippingAt,
        shippingFee: config.shippingFee,
        codEnabled: config.codEnabled,
        codFee: config.codFee,
        codMaxOrder: config.codMaxOrder,
        razorpayEnabled: config.razorpayEnabled,
        razorpayKeyId: config.razorpayEnabled ? config.razorpay.keyId : null,
        whatsappNumber: config.whatsappNumber,
        states: INDIAN_STATES
    });
});

router.get('/products', (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(listProducts());
});

router.post('/quote', (req, res) => {
    const q = quote({
        items: req.body?.items,
        couponCode: req.body?.coupon,
        phone: normalisePhone(req.body?.phone),
        paymentMethod: req.body?.paymentMethod
    });
    res.json(q);
});

router.post('/orders', orderLimiter, wrap(async (req, res) => {
    const customer = validateCustomer(req.body?.customer);
    const { order, razorpayOrder } = await orders.createOrder({
        customer,
        items: req.body?.items,
        couponCode: req.body?.coupon,
        paymentMethod: req.body?.paymentMethod
    });
    const out = { order: orders.publicView(order) };
    if (razorpayOrder) {
        out.razorpay = {
            key: config.razorpay.keyId,
            orderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            prefill: { name: order.customer_name, email: order.email || '', contact: '+91' + order.phone }
        };
    }
    res.status(201).json(out);
}));

router.post('/orders/verify', orderLimiter, (req, res) => {
    const orderId = clean(req.body?.razorpay_order_id, 64);
    const paymentId = clean(req.body?.razorpay_payment_id, 64);
    const signature = clean(req.body?.razorpay_signature, 128);
    if (!config.razorpayEnabled || !orderId || !paymentId || !signature) throw new HttpError(400, 'Invalid payment details.');
    if (!razorpay.verifyPaymentSignature({ orderId, paymentId, signature })) {
        throw new HttpError(400, 'Payment could not be verified. If money was deducted, it will be refunded automatically, or contact us.');
    }
    const order = orders.markPaid({ razorpayOrderId: orderId, razorpayPaymentId: paymentId });
    if (!order) throw new HttpError(404, 'Order not found.');
    res.json({ order: orders.publicView(order) });
});

router.post('/orders/track', lookupLimiter, (req, res) => {
    const num = clean(req.body?.orderNumber, 30).toUpperCase();
    const phone = normalisePhone(req.body?.phone);
    const order = num && phone ? orders.getByNumber(num) : null;
    if (!order || order.phone !== phone) throw new HttpError(404, 'We could not find an order with that number and phone. Please check and try again.');
    res.json({ order: orders.publicView(order) });
});

router.post('/subscribe', formLimiter, (req, res) => {
    const email = clean(req.body?.email, 160).toLowerCase();
    if (!isEmail(email)) throw new HttpError(422, 'Please enter a valid email address.');
    db.prepare('INSERT OR IGNORE INTO subscribers (email) VALUES (?)').run(email);
    res.json({ ok: true });
});

router.post('/contact', formLimiter, (req, res) => {
    const msg = {
        name: clean(req.body?.name, 80),
        email: clean(req.body?.email, 160).toLowerCase() || null,
        phone: normalisePhone(req.body?.phone),
        message: clean(req.body?.message, 2000)
    };
    // Honeypot field: real visitors never fill this in
    if (req.body?.website) return res.json({ ok: true });
    const errors = {};
    if (msg.name.length < 2) errors.name = 'Please enter your name.';
    if (!msg.email && !msg.phone) errors.email = 'Please give an email or phone number so we can reply.';
    if (msg.email && !isEmail(msg.email)) errors.email = 'Please enter a valid email address.';
    if (msg.message.length < 5) errors.message = 'Please write a message.';
    if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields.', errors);
    db.prepare('INSERT INTO messages (name, email, phone, message) VALUES (?, ?, ?, ?)').run(msg.name, msg.email, msg.phone, msg.message);
    mailer.contactMessage(msg);
    res.json({ ok: true });
});

/* Razorpay webhook — mounted with a raw body parser in server.js */
function webhook(req, res) {
    if (!razorpay.verifyWebhookSignature(req.body, req.get('X-Razorpay-Signature'))) {
        return res.status(400).json({ error: 'Invalid signature' });
    }
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).end(); }
    const payment = event?.payload?.payment?.entity;
    const rzpOrder = event?.payload?.order?.entity;

    if ((event.event === 'payment.captured' || event.event === 'order.paid') && (payment?.order_id || rzpOrder?.id)) {
        orders.markPaid({ razorpayOrderId: payment?.order_id || rzpOrder.id, razorpayPaymentId: payment?.id || null });
    } else if (event.event === 'payment.failed' && payment?.order_id) {
        orders.markPaymentFailed(payment.order_id);
    }
    res.json({ ok: true });
}

module.exports = { router, webhook };
