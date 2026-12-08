const crypto = require('crypto');
const config = require('../config');
const { db, transaction } = require('../db');
const { quote } = require('./pricing');
const { HttpError } = require('../lib/validate');
const razorpay = require('../lib/razorpay');
const mailer = require('../lib/mailer');

const STATUSES = ['pending_payment', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'failed'];

function newOrderNumber() {
    const d = new Date();
    const ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 10; attempt++) {
        const rand = Array.from(crypto.randomBytes(5), b => alphabet[b % alphabet.length]).join('');
        const num = `VG${ymd}-${rand}`;
        if (!db.prepare('SELECT 1 FROM orders WHERE order_number = ?').get(num)) return num;
    }
    throw new Error('Could not generate order number');
}

const getByNumber = num => db.prepare('SELECT * FROM orders WHERE order_number = ?').get(num);

function deductStock(order) {
    if (order.stock_deducted) return;
    const upd = db.prepare('UPDATE variants SET stock = MAX(stock - ?, 0) WHERE id = ?');
    for (const item of JSON.parse(order.items)) upd.run(item.qty, item.variantId);
    db.prepare('UPDATE orders SET stock_deducted = 1 WHERE id = ?').run(order.id);
}

function restoreStock(order) {
    if (!order.stock_deducted) return;
    const upd = db.prepare('UPDATE variants SET stock = stock + ? WHERE id = ?');
    for (const item of JSON.parse(order.items)) upd.run(item.qty, item.variantId);
    db.prepare('UPDATE orders SET stock_deducted = 0 WHERE id = ?').run(order.id);
}

/**
 * Create an order. COD orders are confirmed immediately.
 * Online orders get a Razorpay order and stay "pending_payment" until verified.
 */
async function createOrder({ customer, items, couponCode, paymentMethod }) {
    if (!['cod', 'online'].includes(paymentMethod)) throw new HttpError(400, 'Please choose a payment method.');
    if (paymentMethod === 'online' && !config.razorpayEnabled) throw new HttpError(400, 'Online payment is not available right now. Please choose Cash on Delivery.');

    const order = transaction(() => {
        const q = quote({ items, couponCode, phone: customer.phone, paymentMethod });
        if (q.problems.length) throw new HttpError(409, q.problems.join(' '), { cart: q.problems });
        if (!q.lines.length) throw new HttpError(400, 'Your cart is empty.');
        if (q.couponError) throw new HttpError(422, q.couponError, { coupon: q.couponError });
        if (paymentMethod === 'cod' && !q.codAvailable) {
            throw new HttpError(400, `Cash on Delivery is available for orders up to ₹${config.codMaxOrder}. Please pay online.`);
        }

        const orderNumber = newOrderNumber();
        const isCod = paymentMethod === 'cod';
        db.prepare(`
            INSERT INTO orders (order_number, customer_name, phone, email, address, city, state, pincode, notes, items,
                subtotal, discount, coupon_code, shipping, cod_fee, total, payment_method, payment_status, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(orderNumber, customer.name, customer.phone, customer.email, customer.address, customer.city, customer.state,
            customer.pincode, customer.notes, JSON.stringify(q.lines), q.subtotal, q.discount, q.coupon?.code ?? null,
            q.shipping, q.codFee, q.total, paymentMethod, isCod ? 'cod_pending' : 'pending', isCod ? 'confirmed' : 'pending_payment');

        const created = getByNumber(orderNumber);
        if (isCod) deductStock(created);
        return getByNumber(orderNumber);
    });

    if (paymentMethod === 'cod') {
        mailer.orderConfirmed(order);
        return { order };
    }

    try {
        const rzp = await razorpay.createOrder({
            amountRupees: order.total,
            receipt: order.order_number,
            notes: { order_number: order.order_number, phone: order.phone }
        });
        db.prepare(`UPDATE orders SET razorpay_order_id = ?, updated_at = datetime('now') WHERE id = ?`).run(rzp.id, order.id);
        return { order: getByNumber(order.order_number), razorpayOrder: rzp };
    } catch (err) {
        db.prepare(`UPDATE orders SET status = 'failed', payment_status = 'failed', admin_note = ?, updated_at = datetime('now') WHERE id = ?`)
            .run('Razorpay order creation failed: ' + err.message, order.id);
        console.error('[razorpay] create order failed:', err.message);
        throw new HttpError(502, 'Could not start the online payment. Please try again or choose Cash on Delivery.');
    }
}

/** Mark an online order as paid. Safe to call more than once (browser callback + webhook). */
function markPaid({ razorpayOrderId, razorpayPaymentId }) {
    let justConfirmed = false;
    const order = transaction(() => {
        const o = db.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?').get(razorpayOrderId);
        if (!o) return null;
        if (o.payment_status === 'paid') return o;
        db.prepare(`UPDATE orders SET payment_status = 'paid', razorpay_payment_id = ?,
                    status = CASE WHEN status IN ('pending_payment', 'failed') THEN 'confirmed' ELSE status END,
                    updated_at = datetime('now') WHERE id = ?`).run(razorpayPaymentId, o.id);
        deductStock(getByNumber(o.order_number));
        justConfirmed = true;
        return getByNumber(o.order_number);
    });
    if (order && justConfirmed) mailer.orderConfirmed(order);
    return order;
}

function markPaymentFailed(razorpayOrderId) {
    db.prepare(`UPDATE orders SET payment_status = 'failed', updated_at = datetime('now')
                WHERE razorpay_order_id = ? AND payment_status != 'paid'`).run(razorpayOrderId);
}

/** What a customer is allowed to see about their own order. */
function publicView(o) {
    return {
        orderNumber: o.order_number,
        status: o.status,
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        items: JSON.parse(o.items).map(i => ({ name: i.name, size: i.size, qty: i.qty, price: i.price, lineTotal: i.lineTotal, image: i.image })),
        subtotal: o.subtotal,
        discount: o.discount,
        couponCode: o.coupon_code,
        shipping: o.shipping,
        codFee: o.cod_fee,
        total: o.total,
        customerName: o.customer_name,
        city: o.city,
        pincode: o.pincode,
        courier: o.courier,
        trackingNumber: o.tracking_number,
        createdAt: o.created_at + 'Z'
    };
}

function adminView(o) {
    return { ...o, items: JSON.parse(o.items), created_at: o.created_at + 'Z', updated_at: o.updated_at + 'Z' };
}

function updateOrder(orderNumber, { status, trackingNumber, courier, adminNote, paymentStatus }) {
    let notify = false;
    const updated = transaction(() => {
        const o = getByNumber(orderNumber);
        if (!o) throw new HttpError(404, 'Order not found.');
        if (status && !STATUSES.includes(status)) throw new HttpError(400, 'Invalid status.');
        if (paymentStatus && !['pending', 'paid', 'failed', 'refunded', 'cod_pending'].includes(paymentStatus)) throw new HttpError(400, 'Invalid payment status.');

        if (status === 'cancelled' && o.status !== 'cancelled') restoreStock(o);
        if (status && status !== 'cancelled' && o.status === 'cancelled' && status !== 'pending_payment') deductStock(getByNumber(orderNumber));
        notify = Boolean(status && status !== o.status);

        db.prepare(`UPDATE orders SET
                status = COALESCE(?, status),
                payment_status = COALESCE(?, payment_status),
                tracking_number = COALESCE(?, tracking_number),
                courier = COALESCE(?, courier),
                admin_note = COALESCE(?, admin_note),
                updated_at = datetime('now')
            WHERE id = ?`).run(status || null, paymentStatus || null, trackingNumber ?? null, courier ?? null, adminNote ?? null, o.id);
        return getByNumber(orderNumber);
    });
    if (notify) mailer.orderStatusChanged(updated);
    return updated;
}

module.exports = { STATUSES, createOrder, markPaid, markPaymentFailed, getByNumber, publicView, adminView, updateOrder };
