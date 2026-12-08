/*
 * All money is calculated here on the server, in whole rupees.
 * The browser only sends product id + size + quantity; it never decides a price.
 */
const config = require('../config');
const { db } = require('../db');
const { findVariant } = require('./catalog');
const { HttpError } = require('../lib/validate');

const MAX_QTY_PER_LINE = 20;
const MAX_LINES = 30;

function normaliseItems(rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) throw new HttpError(400, 'Your cart is empty.');
    if (rawItems.length > MAX_LINES) throw new HttpError(400, 'Too many items in cart.');

    // Merge duplicate lines (same product + size)
    const merged = new Map();
    for (const raw of rawItems) {
        const id = String(raw?.id ?? '').slice(0, 50);
        const size = String(raw?.size ?? '').slice(0, 50);
        const qty = Math.floor(Number(raw?.qty));
        if (!id || !size || !Number.isFinite(qty) || qty < 1) throw new HttpError(400, 'Invalid cart item.');
        const key = id + '|' + size;
        merged.set(key, { id, size, qty: Math.min(MAX_QTY_PER_LINE, (merged.get(key)?.qty || 0) + qty) });
    }
    return [...merged.values()];
}

function isFirstOrder(phone) {
    if (!phone) return true;
    const row = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE phone = ? AND status NOT IN ('pending_payment', 'cancelled', 'failed')`).get(phone);
    return row.n === 0;
}

/**
 * Build an authoritative quote.
 * @returns {{ lines, subtotal, mrpTotal, discount, coupon, couponError, shipping, codFee, total, codAvailable }}
 */
function quote({ items, couponCode, phone, paymentMethod }) {
    const wanted = normaliseItems(items);
    const lines = [];
    const problems = [];

    for (const item of wanted) {
        const v = findVariant(item.id, item.size);
        if (!v) { problems.push(`${item.id} (${item.size}) is no longer available.`); continue; }
        if (v.stock < item.qty) {
            problems.push(v.stock > 0
                ? `Only ${v.stock} left of ${v.product_name} (${v.size}).`
                : `${v.product_name} (${v.size}) is out of stock.`);
            continue;
        }
        lines.push({
            id: item.id,
            variantId: v.id,
            name: v.product_name,
            size: v.size,
            sku: v.sku,
            image: v.product_image,
            qty: item.qty,
            price: v.price,
            mrp: v.mrp,
            lineTotal: v.price * item.qty
        });
    }

    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
    const mrpTotal = lines.reduce((s, l) => s + l.mrp * l.qty, 0);

    let discount = 0, coupon = null, couponError = null;
    const code = String(couponCode || '').trim().toUpperCase().slice(0, 30);
    if (code) {
        const c = db.prepare('SELECT * FROM coupons WHERE code = ? AND active = 1').get(code);
        if (!c) couponError = 'This coupon code is not valid.';
        else if (subtotal < c.min_order) couponError = `Add items worth ₹${c.min_order - subtotal} more to use ${c.code}.`;
        else if (c.first_order_only && !isFirstOrder(phone)) couponError = `${c.code} is only valid on your first order.`;
        else {
            discount = Math.floor(subtotal * c.percent_off / 100);
            if (c.max_discount) discount = Math.min(discount, c.max_discount);
            coupon = { code: c.code, percentOff: c.percent_off };
        }
    }

    const afterDiscount = subtotal - discount;
    const shipping = subtotal === 0 || afterDiscount >= config.freeShippingAt ? 0 : config.shippingFee;
    const codAvailable = config.codEnabled && afterDiscount + shipping <= config.codMaxOrder;
    const codFee = paymentMethod === 'cod' ? config.codFee : 0;
    const total = afterDiscount + shipping + codFee;

    return { lines, problems, subtotal, mrpTotal, discount, coupon, couponError, shipping, codFee, total, codAvailable };
}

module.exports = { quote, isFirstOrder };
