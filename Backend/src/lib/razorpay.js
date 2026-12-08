/* Minimal Razorpay client using the REST API (no SDK needed). */
const crypto = require('crypto');
const config = require('../config');

const API = 'https://api.razorpay.com/v1';

function authHeader() {
    const { keyId, keySecret } = config.razorpay;
    return 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
}

async function request(method, path, body) {
    const res = await fetch(API + path, {
        method,
        headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const msg = data?.error?.description || `Razorpay error ${res.status}`;
        throw new Error(msg);
    }
    return data;
}

/** amountRupees is converted to paise. */
function createOrder({ amountRupees, receipt, notes }) {
    return request('POST', '/orders', {
        amount: Math.round(amountRupees * 100),
        currency: 'INR',
        receipt,
        notes
    });
}

function fetchOrderPayments(razorpayOrderId) {
    return request('GET', `/orders/${encodeURIComponent(razorpayOrderId)}/payments`);
}

function safeEqual(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Signature returned to the browser by Razorpay Checkout after payment. */
function verifyPaymentSignature({ orderId, paymentId, signature }) {
    const expected = crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
    return safeEqual(expected, signature);
}

/** Signature on webhook calls (computed over the raw request body). */
function verifyWebhookSignature(rawBody, signature) {
    if (!config.razorpay.webhookSecret || !signature) return false;
    const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
    return safeEqual(expected, signature);
}

module.exports = { createOrder, fetchOrderPayments, verifyPaymentSignature, verifyWebhookSignature };
