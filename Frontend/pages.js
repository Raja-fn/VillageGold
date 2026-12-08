/* Shared helpers for sub-pages (checkout, track, contact, policies). */
const VG = (() => {
    const $ = (s, r = document) => r.querySelector(s);
    const rupee = n => '₹' + Number(n).toLocaleString('en-IN');
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const storage = {
        get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
        set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* unavailable */ } },
        remove(key) { try { localStorage.removeItem(key); } catch { /* unavailable */ } }
    };

    async function api(path, body) {
        const res = await fetch('/api' + path, body === undefined ? {} : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || 'Something went wrong. Please try again.');
            err.fields = data.fields;
            err.status = res.status;
            throw err;
        }
        return data;
    }

    let toastTimer;
    function toast(msg, icon = 'fa-circle-check') {
        const el = $('#toast');
        if (!el) return;
        el.innerHTML = `<i class="fas ${icon}"></i> ${esc(msg)}`;
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
    }

    function alertBox(el, type, msg) {
        if (!el) return;
        el.innerHTML = msg ? `<div class="form-alert ${type}" role="alert"><i class="fas ${type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'}"></i><span>${esc(msg)}</span></div>` : '';
    }

    /** Show server-side field errors next to inputs (matched by name attribute). */
    function showFieldErrors(form, fields = {}) {
        form.querySelectorAll('.field').forEach(f => {
            f.classList.remove('invalid');
            const e = f.querySelector('.err'); if (e) e.textContent = '';
        });
        let first = null;
        Object.entries(fields || {}).forEach(([name, msg]) => {
            const input = form.querySelector(`[name="${name}"]`);
            const field = input?.closest('.field');
            if (!field) return;
            field.classList.add('invalid');
            const e = field.querySelector('.err'); if (e) e.textContent = msg;
            first = first || input;
        });
        if (first) first.focus();
    }

    function cartCount() {
        const items = storage.get('vg-cart', []);
        const n = Array.isArray(items) ? items.reduce((s, i) => s + (Number(i.qty) || 0), 0) : 0;
        const el = $('#cart-count');
        if (el) el.textContent = n;
    }

    const STEPS = [
        { key: 'confirmed', label: 'Confirmed', icon: 'fa-check' },
        { key: 'packed', label: 'Packed', icon: 'fa-box' },
        { key: 'shipped', label: 'Shipped', icon: 'fa-truck' },
        { key: 'delivered', label: 'Delivered', icon: 'fa-house' }
    ];
    const STATUS_LABEL = {
        pending_payment: 'Awaiting payment', confirmed: 'Confirmed', packed: 'Packed',
        shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', failed: 'Payment failed'
    };

    function orderCard(o, { showTimeline = true } = {}) {
        const idx = STEPS.findIndex(s => s.key === o.status);
        const timeline = showTimeline && idx >= 0 ? `
            <div class="timeline" aria-label="Order progress">
                <span class="bar-fill" style="width:${idx * 25}%"></span>
                ${STEPS.map((s, i) => `<div class="tl-step ${i <= idx ? 'done' : ''}"><span class="dot"><i class="fas ${s.icon}"></i></span>${s.label}</div>`).join('')}
            </div>` : '';
        const tracking = o.trackingNumber
            ? `<p class="form-alert success"><i class="fas fa-truck"></i><span>Shipped via <strong>${esc(o.courier || 'courier')}</strong> · Tracking no. <strong>${esc(o.trackingNumber)}</strong></span></p>` : '';
        const payment = o.paymentMethod === 'cod' ? 'Cash on Delivery' : (o.paymentStatus === 'paid' ? 'Paid online' : 'Online payment ' + esc(o.paymentStatus));
        return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap">
                <div><strong>Order ${esc(o.orderNumber)}</strong><br><small style="color:var(--muted)">${new Date(o.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · ${payment}</small></div>
                <span class="status-chip ${esc(o.status)}">${STATUS_LABEL[o.status] || esc(o.status)}</span>
            </div>
            ${timeline}
            ${tracking}
            <div style="margin-top:1rem">
                ${o.items.map(i => `
                    <div class="summary-line">
                        <div class="thumb"><img src="${esc(i.image)}" alt=""><span class="q">${i.qty}</span></div>
                        <div><h4>${esc(i.name)}</h4><small>${esc(i.size)}</small></div>
                        <strong>${rupee(i.lineTotal)}</strong>
                    </div>`).join('')}
            </div>
            <div class="totals">
                <div class="cart-row"><span>Subtotal</span><span>${rupee(o.subtotal)}</span></div>
                ${o.discount ? `<div class="cart-row muted"><span>Discount${o.couponCode ? ' (' + esc(o.couponCode) + ')' : ''}</span><span>−${rupee(o.discount)}</span></div>` : ''}
                <div class="cart-row muted"><span>Shipping</span><span>${o.shipping ? rupee(o.shipping) : 'FREE'}</span></div>
                ${o.codFee ? `<div class="cart-row muted"><span>COD fee</span><span>${rupee(o.codFee)}</span></div>` : ''}
                <div class="cart-row total"><span>Total</span><strong>${rupee(o.total)}</strong></div>
            </div>`;
    }

    return { $, rupee, esc, storage, api, toast, alertBox, showFieldErrors, cartCount, orderCard };
})();

document.addEventListener('DOMContentLoaded', () => {
    const { $, api, alertBox, showFieldErrors, toast, orderCard } = VG;
    $('#year') && ($('#year').textContent = new Date().getFullYear());
    VG.cartCount();

    const header = $('#header');
    if (header) {
        const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 20);
        window.addEventListener('scroll', onScroll, { passive: true });
    }

    /* ---------- Track order page ---------- */
    const trackForm = $('#track-form');
    if (trackForm) {
        const params = new URLSearchParams(location.search);
        if (params.get('order')) $('#t-order').value = params.get('order');
        const lastPhone = VG.storage.get('vg-address', {})?.phone;
        if (lastPhone) $('#t-phone').value = lastPhone;

        trackForm.addEventListener('submit', async e => {
            e.preventDefault();
            const btn = trackForm.querySelector('button[type=submit]');
            alertBox($('#track-alert'));
            $('#track-result').innerHTML = '';
            const orderNumber = $('#t-order').value.trim();
            const phone = $('#t-phone').value.trim();
            if (!orderNumber || !phone) return alertBox($('#track-alert'), 'error', 'Please enter both your order number and mobile number.');
            btn.disabled = true;
            try {
                const { order } = await api('/orders/track', { orderNumber, phone });
                $('#track-result').innerHTML = `<div class="card" style="margin-top:1.4rem">${orderCard(order)}</div>`;
            } catch (err) {
                alertBox($('#track-alert'), 'error', err.message);
            } finally {
                btn.disabled = false;
            }
        });
        if ($('#t-order').value && $('#t-phone').value) trackForm.requestSubmit();
    }

    /* ---------- Contact page ---------- */
    const contactForm = $('#contact-form');
    if (contactForm) {
        contactForm.addEventListener('submit', async e => {
            e.preventDefault();
            const btn = contactForm.querySelector('button[type=submit]');
            const data = Object.fromEntries(new FormData(contactForm));
            alertBox($('#contact-alert'));
            btn.disabled = true;
            try {
                await api('/contact', data);
                contactForm.reset();
                showFieldErrors(contactForm, {});
                alertBox($('#contact-alert'), 'success', 'Thank you! Your message has been sent. We will get back to you soon.');
                toast('Message sent');
            } catch (err) {
                showFieldErrors(contactForm, err.fields);
                alertBox($('#contact-alert'), 'error', err.status ? err.message : 'Could not send your message. Please WhatsApp or email us instead.');
            } finally {
                btn.disabled = false;
            }
        });
    }
});
