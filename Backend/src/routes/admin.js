const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { db } = require('../db');
const auth = require('../lib/auth');
const { listProducts } = require('../services/catalog');
const orders = require('../services/orders');
const razorpay = require('../lib/razorpay');
const { HttpError, clean } = require('../lib/validate');

const router = express.Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many login attempts. Try again in 15 minutes.' } });

router.post('/login', loginLimiter, (req, res) => {
    if (!config.adminPassword) throw new HttpError(503, 'Admin login is disabled. Set ADMIN_PASSWORD in the .env file.');
    if (!auth.checkPassword(req.body?.password || '')) throw new HttpError(401, 'Wrong password.');
    auth.issue(res);
    res.json({ ok: true });
});
router.post('/logout', (req, res) => { auth.clear(res); res.json({ ok: true }); });
router.get('/me', (req, res) => res.json({ authed: auth.isAuthed(req) }));

router.use(auth.requireAdmin);

/* ---------- dashboard ---------- */
router.get('/stats', (req, res) => {
    const live = `status NOT IN ('pending_payment', 'failed', 'cancelled')`;
    const one = sql => db.prepare(sql).get();
    res.json({
        today: one(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE ${live} AND date(created_at) = date('now')`),
        month: one(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE ${live} AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`),
        allTime: one(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE ${live}`),
        toShip: one(`SELECT COUNT(*) AS n FROM orders WHERE status IN ('confirmed', 'packed')`).n,
        lowStock: db.prepare(`SELECT p.name, v.size, v.stock FROM variants v JOIN products p ON p.id = v.product_id WHERE v.active = 1 AND v.stock <= 10 ORDER BY v.stock`).all(),
        unreadMessages: one(`SELECT COUNT(*) AS n FROM messages WHERE handled = 0`).n,
        subscribers: one(`SELECT COUNT(*) AS n FROM subscribers`).n,
        emailEnabled: require('../lib/mailer').enabled(),
        razorpayEnabled: config.razorpayEnabled
    });
});

/* ---------- orders ---------- */
function orderFilter(query) {
    const where = [];
    const params = [];
    if (query.status && orders.STATUSES.includes(query.status)) { where.push('status = ?'); params.push(query.status); }
    const q = clean(query.q, 80);
    if (q) {
        where.push('(order_number LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR email LIKE ?)');
        params.push(...Array(4).fill(`%${q}%`));
    }
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
}

router.get('/orders', (req, res) => {
    const { sql, params } = orderFilter(req.query);
    const limit = 25;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM orders ${sql}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM orders ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), orders: rows.map(orders.adminView) });
});

router.get('/orders/export.csv', (req, res) => {
    const { sql, params } = orderFilter(req.query);
    const rows = db.prepare(`SELECT * FROM orders ${sql} ORDER BY id DESC`).all(...params);
    const cols = ['order_number', 'created_at', 'status', 'payment_method', 'payment_status', 'customer_name', 'phone', 'email', 'address', 'city', 'state', 'pincode', 'items', 'subtotal', 'discount', 'coupon_code', 'shipping', 'cod_fee', 'total', 'courier', 'tracking_number', 'razorpay_payment_id'];
    const cell = v => {
        let s = String(v ?? '');
        if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
        return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [cols.join(',')].concat(rows.map(r => cols.map(c => c === 'items'
        ? cell(JSON.parse(r.items).map(i => `${i.name} ${i.size} x${i.qty}`).join('; '))
        : cell(r[c])).join(',')));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="villagegold-orders-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
});

router.get('/orders/:num', (req, res) => {
    const o = orders.getByNumber(req.params.num);
    if (!o) throw new HttpError(404, 'Order not found.');
    res.json(orders.adminView(o));
});

router.patch('/orders/:num', (req, res) => {
    const b = req.body || {};
    const o = orders.updateOrder(req.params.num, {
        status: b.status ? clean(b.status, 20) : undefined,
        paymentStatus: b.paymentStatus ? clean(b.paymentStatus, 20) : undefined,
        trackingNumber: b.trackingNumber !== undefined ? clean(b.trackingNumber, 60) : undefined,
        courier: b.courier !== undefined ? clean(b.courier, 60) : undefined,
        adminNote: b.adminNote !== undefined ? clean(b.adminNote, 500) : undefined
    });
    res.json(orders.adminView(o));
});

/* Ask Razorpay whether a "pending payment" order was actually paid (e.g. customer closed the tab). */
router.post('/orders/:num/sync-payment', wrap(async (req, res) => {
    const o = orders.getByNumber(req.params.num);
    if (!o) throw new HttpError(404, 'Order not found.');
    if (!o.razorpay_order_id || !config.razorpayEnabled) throw new HttpError(400, 'This order has no Razorpay payment to check.');
    const result = await razorpay.fetchOrderPayments(o.razorpay_order_id);
    const captured = (result.items || []).find(p => p.status === 'captured');
    if (captured) orders.markPaid({ razorpayOrderId: o.razorpay_order_id, razorpayPaymentId: captured.id });
    res.json({ paid: Boolean(captured), order: orders.adminView(orders.getByNumber(o.order_number)) });
}));

/* ---------- products ---------- */
router.get('/products', (req, res) => res.json(listProducts({ includeInactive: true })));

router.patch('/products/:id', (req, res) => {
    const b = req.body || {};
    const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!p) throw new HttpError(404, 'Product not found.');
    const rating = b.rating !== undefined ? Number(b.rating) : p.rating;
    if (!(rating >= 0 && rating <= 5)) throw new HttpError(400, 'Rating must be between 0 and 5.');
    db.prepare(`UPDATE products SET name = ?, sub = ?, description = ?, rating = ?, tag_text = ?, active = ? WHERE id = ?`).run(
        b.name !== undefined ? clean(b.name, 120) || p.name : p.name,
        b.sub !== undefined ? clean(b.sub, 120) : p.sub,
        b.description !== undefined ? clean(b.description, 1000) : p.description,
        rating,
        b.tagText !== undefined ? (clean(b.tagText, 30) || null) : p.tag_text,
        b.active !== undefined ? (b.active ? 1 : 0) : p.active,
        p.id
    );
    res.json(listProducts({ includeInactive: true }).find(x => x.id === p.id));
});

router.patch('/variants/:id', (req, res) => {
    const b = req.body || {};
    const v = db.prepare('SELECT * FROM variants WHERE id = ?').get(req.params.id);
    if (!v) throw new HttpError(404, 'Variant not found.');
    const price = b.price !== undefined ? Math.round(Number(b.price)) : v.price;
    const mrp = b.mrp !== undefined ? Math.round(Number(b.mrp)) : v.mrp;
    const stock = b.stock !== undefined ? Math.round(Number(b.stock)) : v.stock;
    if (!(price > 0) || !(mrp > 0) || !(stock >= 0)) throw new HttpError(400, 'Price and MRP must be above 0 and stock cannot be negative.');
    if (price > mrp) throw new HttpError(400, 'Selling price cannot be higher than MRP.');
    db.prepare('UPDATE variants SET price = ?, mrp = ?, stock = ?, active = ? WHERE id = ?')
        .run(price, mrp, stock, b.active !== undefined ? (b.active ? 1 : 0) : v.active, v.id);
    res.json(db.prepare('SELECT * FROM variants WHERE id = ?').get(v.id));
});

/* ---------- coupons ---------- */
router.get('/coupons', (req, res) => res.json(db.prepare('SELECT * FROM coupons ORDER BY code').all()));

router.post('/coupons', (req, res) => {
    const b = req.body || {};
    const code = clean(b.code, 30).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const pct = Math.round(Number(b.percentOff));
    if (code.length < 3) throw new HttpError(400, 'Coupon code must be at least 3 letters/numbers.');
    if (!(pct >= 1 && pct <= 90)) throw new HttpError(400, 'Discount must be between 1% and 90%.');
    db.prepare(`INSERT INTO coupons (code, percent_off, min_order, max_discount, first_order_only, active) VALUES (?, ?, ?, ?, ?, 1)
                ON CONFLICT(code) DO UPDATE SET percent_off = excluded.percent_off, min_order = excluded.min_order,
                max_discount = excluded.max_discount, first_order_only = excluded.first_order_only, active = 1`)
        .run(code, pct, Math.max(0, Math.round(Number(b.minOrder) || 0)), b.maxDiscount ? Math.round(Number(b.maxDiscount)) : null, b.firstOrderOnly ? 1 : 0);
    res.json(db.prepare('SELECT * FROM coupons WHERE code = ?').get(code));
});

router.patch('/coupons/:code', (req, res) => {
    const r = db.prepare('UPDATE coupons SET active = ? WHERE code = ?').run(req.body?.active ? 1 : 0, req.params.code);
    if (!r.changes) throw new HttpError(404, 'Coupon not found.');
    res.json({ ok: true });
});

/* ---------- subscribers & messages ---------- */
router.get('/subscribers', (req, res) => res.json(db.prepare('SELECT * FROM subscribers ORDER BY id DESC').all()));
router.get('/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY handled, id DESC LIMIT 200').all()));
router.patch('/messages/:id', (req, res) => {
    db.prepare('UPDATE messages SET handled = ? WHERE id = ?').run(req.body?.handled ? 1 : 0, req.params.id);
    res.json({ ok: true });
});

module.exports = router;
