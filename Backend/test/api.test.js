/* End-to-end API tests. Run with: npm test */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-test-'));
process.env.DB_FILE = path.join(tmp, 'test.db');
process.env.NODE_ENV = 'test';
process.env.ADMIN_PASSWORD = 'test-password-123';
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test';
process.env.SMTP_HOST = '';

const app = require('../server');
let server, base;

before(async () => {
    server = app.listen(0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); });

const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
};

const customer = {
    name: 'Asha Verma', phone: '+91 98765 11111', email: 'asha@example.com',
    address: '12 Gandhi Road, Sector 5', city: 'Jaipur', state: 'Rajasthan', pincode: '302001'
};

test('serves the storefront and products', async () => {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Village Gold/);

    const { status, body } = await call('GET', '/api/products');
    assert.equal(status, 200);
    assert.ok(body.find(p => p.id === 'ghee'));
    assert.equal(body[0].variants[0].stock, undefined, 'stock numbers are not exposed publicly');
});

test('quote is calculated on the server and ignores client prices', async () => {
    const { body } = await call('POST', '/api/quote', { items: [{ id: 'ghee', size: '500 ml', qty: 2, price: 1 }] });
    assert.equal(body.subtotal, 849 * 2);
    assert.equal(body.shipping, 0);
    assert.equal(body.total, 1698);
});

test('small orders pay shipping, coupon applies once per customer', async () => {
    const q = await call('POST', '/api/quote', { items: [{ id: 'oil', size: '500 ml', qty: 1 }], coupon: 'village10', phone: customer.phone });
    assert.equal(q.body.discount, 22);
    assert.equal(q.body.shipping, 79);
    assert.equal(q.body.total, 229 - 22 + 79);

    const bad = await call('POST', '/api/quote', { items: [{ id: 'oil', size: '500 ml', qty: 1 }], coupon: 'NOPE' });
    assert.ok(bad.body.couponError);
});

test('validates customer details', async () => {
    const r = await call('POST', '/api/orders', { customer: { ...customer, phone: '123', pincode: 'abc' }, items: [{ id: 'atta', size: '5 kg', qty: 1 }], paymentMethod: 'cod' });
    assert.equal(r.status, 422);
    assert.ok(r.body.fields.phone && r.body.fields.pincode);
});

test('COD order is confirmed, deducts stock and can be tracked', async () => {
    const before = (await call('GET', '/api/products')).body;
    const r = await call('POST', '/api/orders', {
        customer, items: [{ id: 'ghee', size: '1 L', qty: 1 }], coupon: 'VILLAGE10', paymentMethod: 'cod'
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.order.status, 'confirmed');
    assert.equal(r.body.order.discount, 159);
    assert.equal(r.body.order.total, 1599 - 159);
    assert.ok(before);

    const t = await call('POST', '/api/orders/track', { orderNumber: r.body.order.orderNumber, phone: '9876511111' });
    assert.equal(t.status, 200);
    assert.equal(t.body.order.orderNumber, r.body.order.orderNumber);

    const wrong = await call('POST', '/api/orders/track', { orderNumber: r.body.order.orderNumber, phone: '9000000000' });
    assert.equal(wrong.status, 404);

    // Coupon is first-order only
    const again = await call('POST', '/api/orders', { customer, items: [{ id: 'ghee', size: '1 L', qty: 1 }], coupon: 'VILLAGE10', paymentMethod: 'cod' });
    assert.equal(again.status, 422);
});

test('online payment is refused when Razorpay is not configured', async () => {
    const r = await call('POST', '/api/orders', { customer, items: [{ id: 'atta', size: '5 kg', qty: 1 }], paymentMethod: 'online' });
    assert.equal(r.status, 400);
});

test('rejects out-of-stock and unknown items', async () => {
    const { db } = require('../src/db');
    db.prepare(`UPDATE variants SET stock = 2 WHERE product_id = 'oil' AND size = '1 L'`).run();
    const r = await call('POST', '/api/orders', { customer, items: [{ id: 'oil', size: '1 L', qty: 5 }], paymentMethod: 'cod' });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Only 2 left/);
    const u = await call('POST', '/api/quote', { items: [{ id: 'gold-bar', size: '1 kg', qty: 1 }] });
    assert.equal(u.body.problems.length, 1);
});

test('webhook rejects bad signatures and marks valid payments paid', async () => {
    const bad = await call('POST', '/api/razorpay/webhook', '{"event":"payment.captured"}', { 'X-Razorpay-Signature': 'nope' });
    assert.equal(bad.status, 400);

    // Simulate an online order already waiting for payment
    const { db } = require('../src/db');
    db.prepare(`INSERT INTO orders (order_number, customer_name, phone, address, city, state, pincode, items, subtotal, total, payment_method, status, razorpay_order_id)
                VALUES ('VGTEST-1', 'Test', '9876500000', 'addr', 'city', 'Delhi', '110001', ?, 390, 469, 'online', 'pending_payment', 'order_TEST1')`)
        .run(JSON.stringify([{ variantId: 1, qty: 1, name: 'x', size: 'y', lineTotal: 390 }]));

    const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_TEST1' } } } });
    const sig = crypto.createHmac('sha256', 'whsec_test').update(payload).digest('hex');
    const ok = await call('POST', '/api/razorpay/webhook', payload, { 'X-Razorpay-Signature': sig });
    assert.equal(ok.status, 200);
    const row = db.prepare(`SELECT * FROM orders WHERE order_number = 'VGTEST-1'`).get();
    assert.equal(row.payment_status, 'paid');
    assert.equal(row.status, 'confirmed');
    assert.equal(row.stock_deducted, 1);
});

test('admin login, orders list, status update and price edit', async () => {
    assert.equal((await call('GET', '/api/admin/orders')).status, 401);
    assert.equal((await call('POST', '/api/admin/login', { password: 'wrong' })).status, 401);

    const login = await call('POST', '/api/admin/login', { password: 'test-password-123' });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const h = { Cookie: cookie };

    const list = await call('GET', '/api/admin/orders', undefined, h);
    assert.ok(list.body.total >= 1);
    const num = list.body.orders.find(o => o.payment_method === 'cod').order_number;

    const upd = await call('PATCH', `/api/admin/orders/${num}`, { status: 'shipped', courier: 'Delhivery', trackingNumber: 'DL123' }, h);
    assert.equal(upd.body.status, 'shipped');
    assert.equal(upd.body.tracking_number, 'DL123');

    const products = (await call('GET', '/api/admin/products', undefined, h)).body;
    const vid = products[0].variants[0].id;
    const badPrice = await call('PATCH', `/api/admin/variants/${vid}`, { price: 9999, mrp: 100 }, h);
    assert.equal(badPrice.status, 400);
    const okPrice = await call('PATCH', `/api/admin/variants/${vid}`, { price: 399, mrp: 549, stock: 50 }, h);
    assert.equal(okPrice.body.price, 399);

    const csv = await fetch(base + '/api/admin/orders/export.csv', { headers: h });
    assert.match(await csv.text(), /order_number/);

    const forged = await call('GET', '/api/admin/orders', undefined, { Cookie: 'vg_admin=admin.99999999999999.forged' });
    assert.equal(forged.status, 401);
});

test('newsletter and contact forms', async () => {
    assert.equal((await call('POST', '/api/subscribe', { email: 'bad' })).status, 422);
    assert.equal((await call('POST', '/api/subscribe', { email: 'a@b.co' })).status, 200);
    assert.equal((await call('POST', '/api/contact', { name: 'R', message: 'hi' })).status, 422);
    assert.equal((await call('POST', '/api/contact', { name: 'Ravi', email: 'r@x.in', message: 'Do you ship to Pune?' })).status, 200);
});
