/* Village Gold admin panel */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rupee = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const STATUS_LABEL = { pending_payment: 'Awaiting payment', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', failed: 'Failed' };
const PAY_LABEL = { pending: 'Pending', paid: 'Paid', failed: 'Failed', refunded: 'Refunded', cod_pending: 'COD' };

async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch('/api/admin' + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin'
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login') { showLogin(); throw new Error('Session expired. Please log in again.'); }
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
}

let toastTimer;
function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, 2600);
}

/* ---------- auth ---------- */
function showLogin() { $('#app-view').hidden = true; $('#login-view').hidden = false; $('#password').focus(); }
function showApp() { $('#login-view').hidden = true; $('#app-view').hidden = false; switchTab('dashboard'); }

$('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('#login-error').hidden = true;
    try {
        await api('/login', { method: 'POST', body: { password: $('#password').value } });
        $('#password').value = '';
        showApp();
    } catch (err) {
        $('#login-error').textContent = err.message;
        $('#login-error').hidden = false;
    }
});
$('#logout-btn').addEventListener('click', async () => { await api('/logout', { method: 'POST' }).catch(() => {}); showLogin(); });

/* ---------- tabs ---------- */
const loaders = {};
function switchTab(tab) {
    $$('.sidebar nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('[data-view]').forEach(v => { v.hidden = v.dataset.view !== tab; });
    loaders[tab]?.().catch(err => toast(err.message, true));
}
$$('.sidebar nav button').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

/* ---------- dashboard ---------- */
loaders.dashboard = async () => {
    const s = await api('/stats');
    const warn = [];
    if (!s.razorpayEnabled) warn.push('Online payments are <strong>off</strong>. Add your Razorpay keys to the <code>.env</code> file to accept UPI/cards.');
    if (!s.emailEnabled) warn.push('Email notifications are <strong>off</strong>. Add SMTP settings to <code>.env</code> to email customers and get new-order alerts.');
    $('#setup-warnings').innerHTML = warn.map(w => `<div class="alert warn"><i class="fas fa-triangle-exclamation"></i> ${w}</div>`).join('');

    $('#stats').innerHTML = `
        <div class="stat highlight"><small>Orders to pack &amp; ship</small><strong>${s.toShip}</strong><span>Confirmed + packed</span></div>
        <div class="stat"><small>Today</small><strong>${rupee(s.today.revenue)}</strong><span>${s.today.orders} orders</span></div>
        <div class="stat"><small>This month</small><strong>${rupee(s.month.revenue)}</strong><span>${s.month.orders} orders</span></div>
        <div class="stat"><small>All time</small><strong>${rupee(s.allTime.revenue)}</strong><span>${s.allTime.orders} orders</span></div>
        <div class="stat"><small>Subscribers</small><strong>${s.subscribers}</strong><span>${s.unreadMessages} unread messages</span></div>`;

    $('#low-stock').innerHTML = s.lowStock.length
        ? s.lowStock.map(v => `<div class="line-items"><div><span>${esc(v.name)} · ${esc(v.size)}</span><span class="stock-low">${v.stock} left</span></div></div>`).join('')
        : '<p class="muted">All products are well stocked.</p>';

    const badge = (el, n) => { el.textContent = n; el.hidden = !n; };
    badge($('#badge-toship'), s.toShip);
    badge($('#badge-msg'), s.unreadMessages);

    const latest = await api('/orders?page=1');
    $('#latest-orders').innerHTML = latest.orders.slice(0, 6).map(o => `
        <div class="line-items"><div style="cursor:pointer" data-open="${esc(o.order_number)}">
            <span><strong>${esc(o.order_number)}</strong> · ${esc(o.customer_name)}</span>
            <span>${rupee(o.total)} <span class="chip ${o.status}">${STATUS_LABEL[o.status]}</span></span>
        </div></div>`).join('') || '<p class="muted">No orders yet.</p>';
};

/* ---------- orders ---------- */
let orderPage = 1;
let searchTimer;
loaders.orders = async () => {
    const q = $('#order-search').value.trim();
    const status = $('#order-status').value;
    const params = new URLSearchParams({ page: orderPage, ...(q && { q }), ...(status && { status }) });
    $('#export-csv').href = '/api/admin/orders/export.csv?' + new URLSearchParams({ ...(q && { q }), ...(status && { status }) });
    const data = await api('/orders?' + params);
    $('#orders-table tbody').innerHTML = data.orders.length ? data.orders.map(o => `
        <tr class="clickable" data-open="${esc(o.order_number)}">
            <td><strong>${esc(o.order_number)}</strong></td>
            <td>${fmtDate(o.created_at)}</td>
            <td>${esc(o.customer_name)}<br><small class="muted">${esc(o.phone)} · ${esc(o.city)}</small></td>
            <td>${o.items.map(i => `${esc(i.name)} ${esc(i.size)} ×${i.qty}`).join('<br>')}</td>
            <td><strong>${rupee(o.total)}</strong></td>
            <td><span class="chip ${o.payment_status}">${o.payment_method === 'cod' ? 'COD' : 'Online'} · ${PAY_LABEL[o.payment_status] || o.payment_status}</span></td>
            <td><span class="chip ${o.status}">${STATUS_LABEL[o.status] || o.status}</span></td>
        </tr>`).join('') : '<tr><td colspan="7" class="empty">No orders found.</td></tr>';
    $('#orders-pager').innerHTML = data.pages > 1 ? `
        <button class="btn small" data-page="${orderPage - 1}" ${orderPage <= 1 ? 'disabled' : ''}>‹ Prev</button>
        <span class="muted">Page ${data.page} of ${data.pages} · ${data.total} orders</span>
        <button class="btn small" data-page="${orderPage + 1}" ${orderPage >= data.pages ? 'disabled' : ''}>Next ›</button>` : `<span class="muted">${data.total} orders</span>`;
};
$('#order-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { orderPage = 1; loaders.orders(); }, 300); });
$('#order-status').addEventListener('change', () => { orderPage = 1; loaders.orders(); });
$('#orders-pager').addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) { orderPage = +b.dataset.page; loaders.orders(); } });

document.addEventListener('click', e => {
    const row = e.target.closest('[data-open]');
    if (row) openOrder(row.dataset.open);
});

/* ---------- order drawer ---------- */
function closeDrawer() { $('#order-drawer').hidden = true; $('#drawer-bg').hidden = true; }
$('#drawer-close').addEventListener('click', closeDrawer);
$('#drawer-bg').addEventListener('click', closeDrawer);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

async function openOrder(num) {
    try {
        const o = await api('/orders/' + encodeURIComponent(num));
        renderDrawer(o);
        $('#order-drawer').hidden = false;
        $('#drawer-bg').hidden = false;
    } catch (err) { toast(err.message, true); }
}

function renderDrawer(o) {
    $('#drawer-title').textContent = 'Order ' + o.order_number;
    const waText = encodeURIComponent(`Namaste ${o.customer_name.split(' ')[0]}, this is Village Gold regarding your order ${o.order_number}.`);
    $('#drawer-body').innerHTML = `
        <div class="actions no-print">
            <span class="chip ${o.status}">${STATUS_LABEL[o.status]}</span>
            <span class="chip ${o.payment_status}">${o.payment_method === 'cod' ? 'Cash on Delivery' : 'Online'} · ${PAY_LABEL[o.payment_status] || o.payment_status}</span>
        </div>
        <div>
            <h3>Customer</h3>
            <dl class="kv">
                <dt>Name</dt><dd>${esc(o.customer_name)}</dd>
                <dt>Phone</dt><dd><a href="tel:+91${esc(o.phone)}">+91 ${esc(o.phone)}</a> · <a class="no-print" href="https://wa.me/91${esc(o.phone)}?text=${waText}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> WhatsApp</a></dd>
                <dt>Email</dt><dd>${o.email ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : '-'}</dd>
                <dt>Address</dt><dd>${esc(o.address)}<br>${esc(o.city)}, ${esc(o.state)} - ${esc(o.pincode)}</dd>
                ${o.notes ? `<dt>Note</dt><dd>${esc(o.notes)}</dd>` : ''}
                <dt>Placed</dt><dd>${new Date(o.created_at).toLocaleString('en-IN')}</dd>
            </dl>
        </div>
        <div>
            <h3>Items</h3>
            <div class="line-items">
                ${o.items.map(i => `<div><span>${esc(i.name)} · ${esc(i.size)} × ${i.qty}${i.sku ? ` <small class="muted">${esc(i.sku)}</small>` : ''}</span><span>${rupee(i.lineTotal)}</span></div>`).join('')}
                <div><span>Subtotal</span><span>${rupee(o.subtotal)}</span></div>
                ${o.discount ? `<div><span>Discount (${esc(o.coupon_code || '')})</span><span>−${rupee(o.discount)}</span></div>` : ''}
                <div><span>Shipping</span><span>${o.shipping ? rupee(o.shipping) : 'FREE'}</span></div>
                ${o.cod_fee ? `<div><span>COD fee</span><span>${rupee(o.cod_fee)}</span></div>` : ''}
                <div class="total"><span>Total ${o.payment_method === 'cod' ? '(collect on delivery)' : ''}</span><span>${rupee(o.total)}</span></div>
            </div>
            ${o.razorpay_payment_id ? `<p class="muted" style="font-size:.82rem;margin-top:.4rem">Razorpay payment: ${esc(o.razorpay_payment_id)}</p>` : ''}
        </div>
        <form class="form-stack no-print" id="order-form">
            <h3>Update order</h3>
            <label>Status
                <select name="status">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
            </label>
            <label>Payment status
                <select name="paymentStatus">${Object.entries(PAY_LABEL).map(([k, v]) => `<option value="${k}" ${k === o.payment_status ? 'selected' : ''}>${v}</option>`).join('')}</select>
            </label>
            <label>Courier<input name="courier" value="${esc(o.courier || '')}" placeholder="Delhivery, India Post, Shiprocket…"></label>
            <label>Tracking number<input name="trackingNumber" value="${esc(o.tracking_number || '')}"></label>
            <label>Internal note<textarea name="adminNote" rows="2">${esc(o.admin_note || '')}</textarea></label>
            <div class="actions">
                <button class="btn primary" type="submit"><i class="fas fa-floppy-disk"></i> Save</button>
                <button class="btn" type="button" id="print-slip"><i class="fas fa-print"></i> Print packing slip</button>
                ${o.payment_method === 'online' && o.payment_status !== 'paid' ? '<button class="btn" type="button" id="sync-pay"><i class="fas fa-rotate"></i> Check payment with Razorpay</button>' : ''}
            </div>
            <p class="muted" style="font-size:.8rem">Changing the status to Shipped, Delivered or Cancelled emails the customer (if they gave an email). Cancelling puts the items back in stock.</p>
        </form>`;

    $('#order-form').addEventListener('submit', async e => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target));
        if (data.status === 'cancelled' && o.status !== 'cancelled' && !confirm('Cancel this order? Stock will be returned.')) return;
        try {
            const updated = await api('/orders/' + encodeURIComponent(o.order_number), { method: 'PATCH', body: data });
            renderDrawer(updated);
            toast('Order updated');
            if (!$('[data-view=orders]').hidden) loaders.orders();
        } catch (err) { toast(err.message, true); }
    });
    $('#print-slip').addEventListener('click', () => window.print());
    $('#sync-pay')?.addEventListener('click', async () => {
        try {
            const r = await api('/orders/' + encodeURIComponent(o.order_number) + '/sync-payment', { method: 'POST' });
            renderDrawer(r.order);
            toast(r.paid ? 'Payment found and order confirmed' : 'No successful payment found for this order', !r.paid);
        } catch (err) { toast(err.message, true); }
    });
}

/* ---------- products ---------- */
loaders.products = async () => {
    const products = await api('/products');
    $('#products-list').innerHTML = products.map(p => `
        <div class="panel product-block" data-product="${esc(p.id)}">
            <img src="/${esc(p.image)}" alt="">
            <div>
                <h3>${esc(p.name)}
                    <label class="switch"><input type="checkbox" data-product-active ${p.active ? 'checked' : ''}> Visible on website</label>
                </h3>
                <p class="muted" style="margin-bottom:.6rem">${esc(p.sub)}</p>
                <div class="table-wrap"><table class="table variant-table">
                    <thead><tr><th>Size</th><th>SKU</th><th>Price ₹</th><th>MRP ₹</th><th>Stock</th><th>On sale</th><th></th></tr></thead>
                    <tbody>${p.variants.map(v => `
                        <tr data-variant="${v.id}">
                            <td><strong>${esc(v.size)}</strong></td>
                            <td class="muted">${esc(v.sku || '-')}</td>
                            <td><input type="number" min="1" name="price" value="${v.price}"></td>
                            <td><input type="number" min="1" name="mrp" value="${v.mrp}"></td>
                            <td><input type="number" min="0" name="stock" value="${v.stock}" class="${v.stock <= 10 ? 'stock-low' : ''}"></td>
                            <td><input type="checkbox" name="active" ${v.active ? 'checked' : ''}></td>
                            <td><button class="btn small primary" data-save-variant>Save</button></td>
                        </tr>`).join('')}
                    </tbody>
                </table></div>
            </div>
        </div>`).join('');
};
$('#products-list').addEventListener('click', async e => {
    const btn = e.target.closest('[data-save-variant]');
    if (!btn) return;
    const row = btn.closest('tr');
    const body = {
        price: +row.querySelector('[name=price]').value,
        mrp: +row.querySelector('[name=mrp]').value,
        stock: +row.querySelector('[name=stock]').value,
        active: row.querySelector('[name=active]').checked
    };
    try {
        await api('/variants/' + row.dataset.variant, { method: 'PATCH', body });
        toast('Saved');
    } catch (err) { toast(err.message, true); }
});
$('#products-list').addEventListener('change', async e => {
    if (!e.target.matches('[data-product-active]')) return;
    const id = e.target.closest('[data-product]').dataset.product;
    try {
        await api('/products/' + encodeURIComponent(id), { method: 'PATCH', body: { active: e.target.checked } });
        toast(e.target.checked ? 'Product is now visible' : 'Product hidden from website');
    } catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
});

/* ---------- coupons ---------- */
loaders.coupons = async () => {
    const coupons = await api('/coupons');
    $('#coupons-table tbody').innerHTML = coupons.map(c => `
        <tr>
            <td><strong>${esc(c.code)}</strong></td>
            <td>${c.percent_off}%</td>
            <td>${c.min_order ? rupee(c.min_order) : '-'}</td>
            <td>${c.max_discount ? rupee(c.max_discount) : 'No limit'}</td>
            <td>${c.first_order_only ? 'Yes' : 'No'}</td>
            <td><label class="switch"><input type="checkbox" data-coupon="${esc(c.code)}" ${c.active ? 'checked' : ''}> ${c.active ? 'Active' : 'Off'}</label></td>
        </tr>`).join('') || '<tr><td colspan="6" class="empty">No coupons yet.</td></tr>';
};
$('#coupon-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    try {
        await api('/coupons', { method: 'POST', body: {
            code: f.code.value, percentOff: +f.percentOff.value, minOrder: +f.minOrder.value || 0,
            maxDiscount: f.maxDiscount.value ? +f.maxDiscount.value : null, firstOrderOnly: f.firstOrderOnly.checked
        } });
        f.reset();
        toast('Coupon saved');
        loaders.coupons();
    } catch (err) { toast(err.message, true); }
});
$('#coupons-table').addEventListener('change', async e => {
    const code = e.target.dataset.coupon;
    if (!code) return;
    try { await api('/coupons/' + encodeURIComponent(code), { method: 'PATCH', body: { active: e.target.checked } }); loaders.coupons(); }
    catch (err) { toast(err.message, true); }
});

/* ---------- messages ---------- */
loaders.messages = async () => {
    const msgs = await api('/messages');
    $('#messages-list').innerHTML = msgs.map(m => `
        <article class="message ${m.handled ? 'handled' : ''}">
            <header>
                <div><strong>${esc(m.name)}</strong> · ${m.email ? `<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ''} ${m.phone ? `· <a href="https://wa.me/91${esc(m.phone)}" target="_blank" rel="noopener">${esc(m.phone)}</a>` : ''}</div>
                <small class="muted">${fmtDate(m.created_at + 'Z')}</small>
            </header>
            <p>${esc(m.message)}</p>
            <label class="switch" style="margin-top:.6rem"><input type="checkbox" data-msg="${m.id}" ${m.handled ? 'checked' : ''}> Mark as handled</label>
        </article>`).join('') || '<div class="panel empty">No messages yet.</div>';
};
$('#messages-list').addEventListener('change', async e => {
    const id = e.target.dataset.msg;
    if (!id) return;
    try { await api('/messages/' + id, { method: 'PATCH', body: { handled: e.target.checked } }); loaders.messages(); }
    catch (err) { toast(err.message, true); }
});

/* ---------- subscribers ---------- */
let subscriberEmails = [];
loaders.subscribers = async () => {
    const subs = await api('/subscribers');
    subscriberEmails = subs.map(s => s.email);
    $('#subs-table tbody').innerHTML = subs.map(s => `<tr><td>${esc(s.email)}</td><td>${fmtDate(s.created_at + 'Z')}</td></tr>`).join('')
        || '<tr><td colspan="2" class="empty">No subscribers yet.</td></tr>';
};
$('#copy-emails').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(subscriberEmails.join(', ')); toast(`Copied ${subscriberEmails.length} emails`); }
    catch { toast('Could not copy. Select the emails manually.', true); }
});

/* ---------- boot ---------- */
api('/me').then(r => (r.authed ? showApp() : showLogin())).catch(showLogin);
