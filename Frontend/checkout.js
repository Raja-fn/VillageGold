/* Checkout: address form → server quote → COD or Razorpay → confirmation. */
document.addEventListener('DOMContentLoaded', async () => {
    const { $, rupee, esc, storage, api, alertBox, showFieldErrors, toast, orderCard } = VG;
    const form = $('#checkout-form');
    const placeBtn = $('#place-btn');

    const show = id => ['checkout-main', 'checkout-empty', 'checkout-success', 'checkout-offline']
        .forEach(x => { $('#' + x).hidden = x !== id; });

    let cart = storage.get('vg-cart', []);
    if (!Array.isArray(cart) || !cart.length) return show('checkout-empty');

    let cfg;
    try {
        cfg = await api('/config');
    } catch {
        show('checkout-offline');
        $('#offline-whatsapp').addEventListener('click', () => {
            const text = 'Namaste Village Gold! I would like to order:\n' + cart.map(i => `• ${i.id} (${i.size}) × ${i.qty}`).join('\n');
            window.open(`https://wa.me/919876543210?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
        });
        return;
    }

    show('checkout-main');

    /* ---------- states + saved address ---------- */
    $('#f-state').insertAdjacentHTML('beforeend', cfg.states.map(s => `<option>${esc(s)}</option>`).join(''));
    const saved = storage.get('vg-address', {});
    ['name', 'phone', 'email', 'address', 'city', 'state', 'pincode'].forEach(k => {
        if (saved[k] && form.elements[k]) form.elements[k].value = saved[k];
    });

    /* ---------- payment options ---------- */
    const optOnline = $('#opt-online');
    const optCod = $('#opt-cod');
    if (!cfg.razorpayEnabled) optOnline.remove();
    if (!cfg.codEnabled) optCod.remove();
    if (cfg.codFee) $('#cod-note').textContent = `Pay when your order arrives (+${rupee(cfg.codFee)} COD fee)`;
    const radios = () => [...form.querySelectorAll('input[name=payment]')];
    const firstRadio = radios()[0];
    if (firstRadio) firstRadio.checked = true;
    else {
        alertBox($('#form-alert'), 'error', 'No payment method is available right now. Please contact us on WhatsApp to order.');
        placeBtn.disabled = true;
    }
    const paymentMethod = () => form.querySelector('input[name=payment]:checked')?.value;
    const markSelected = () => radios().forEach(r => r.closest('.pay-option').classList.toggle('selected', r.checked));
    markSelected();

    /* ---------- quote ---------- */
    let couponCode = '';
    let lastQuote = null;
    let quoteSeq = 0;

    async function refreshQuote() {
        const seq = ++quoteSeq;
        try {
            const q = await api('/quote', { items: cart, coupon: couponCode, phone: form.elements.phone.value, paymentMethod: paymentMethod() });
            if (seq !== quoteSeq) return;
            lastQuote = q;
            renderSummary(q);
        } catch (err) {
            alertBox($('#summary-alert'), 'error', err.message);
        }
    }

    function renderSummary(q) {
        $('#summary-lines').innerHTML = q.lines.map(l => `
            <div class="summary-line">
                <div class="thumb"><img src="${esc(l.image)}" alt=""><span class="q">${l.qty}</span></div>
                <div><h4>${esc(l.name)}</h4><small>${esc(l.size)} · ${rupee(l.price)} each</small></div>
                <strong>${rupee(l.lineTotal)}</strong>
            </div>`).join('');

        if (q.problems.length) {
            $('#summary-alert').innerHTML = `<div class="form-alert warn"><i class="fas fa-triangle-exclamation"></i><div>${q.problems.map(esc).join('<br>')}
                <br><button type="button" class="btn-link" id="fix-cart" style="text-align:left">Update my cart</button></div></div>`;
            $('#fix-cart').addEventListener('click', () => {
                cart = q.lines.map(l => ({ id: l.id, size: l.size, qty: l.qty }));
                storage.set('vg-cart', cart);
                VG.cartCount();
                if (!cart.length) return show('checkout-empty');
                refreshQuote();
            });
        } else {
            $('#summary-alert').innerHTML = '';
        }

        $('#t-subtotal').textContent = rupee(q.subtotal);
        $('#row-discount').hidden = !q.discount;
        $('#t-discount').textContent = '−' + rupee(q.discount);
        $('#t-shipping').textContent = q.shipping ? rupee(q.shipping) : 'FREE';
        $('#row-cod').hidden = !q.codFee;
        $('#t-cod').textContent = rupee(q.codFee);
        $('#t-total').textContent = rupee(q.total);
        const saving = q.mrpTotal - q.subtotal + q.discount;
        $('#t-savings').innerHTML = saving > 0 ? `<i class="fas fa-tag"></i> You save <strong>${rupee(saving)}</strong> on this order` : '';

        const msg = $('#coupon-msg');
        if (couponCode && q.coupon) { msg.className = 'coupon-msg ok'; msg.textContent = `✓ ${q.coupon.code} applied: ${q.coupon.percentOff}% off`; }
        else if (couponCode && q.couponError) { msg.className = 'coupon-msg bad'; msg.textContent = q.couponError; }
        else { msg.className = 'coupon-msg'; msg.textContent = ''; }

        // Cash on Delivery limit
        const codInput = optCod?.querySelector('input');
        if (codInput) {
            codInput.disabled = !q.codAvailable;
            optCod.classList.toggle('disabled', !q.codAvailable);
            $('#cod-note').textContent = q.codAvailable
                ? (cfg.codFee ? `Pay when your order arrives (+${rupee(cfg.codFee)} COD fee)` : 'Pay when your order arrives')
                : `Available for orders up to ${rupee(cfg.codMaxOrder)}`;
            if (!q.codAvailable && codInput.checked) {
                const online = optOnline?.querySelector('input');
                if (online) { online.checked = true; markSelected(); refreshQuote(); }
            }
        }
        placeBtn.disabled = !q.lines.length || q.problems.length > 0;
        placeBtn.innerHTML = `<i class="fas fa-lock"></i> ${paymentMethod() === 'online' ? 'Pay' : 'Place Order'} · ${rupee(q.total)}`;
    }

    $('#apply-coupon').addEventListener('click', () => { couponCode = $('#coupon').value.trim(); refreshQuote(); });
    $('#coupon').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#apply-coupon').click(); } });
    radios().forEach(r => r.addEventListener('change', () => { markSelected(); refreshQuote(); }));
    form.elements.phone.addEventListener('change', () => { if (couponCode) refreshQuote(); });
    await refreshQuote();

    /* ---------- client-side checks (the server re-validates everything) ---------- */
    function localErrors(c) {
        const e = {};
        if (c.name.trim().length < 2) e.name = 'Please enter your full name.';
        if (!/^(\+?91|0)?[6-9]\d{9}$/.test(c.phone.replace(/[\s-]/g, ''))) e.phone = 'Please enter a valid 10-digit mobile number.';
        if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) e.email = 'Please enter a valid email address.';
        if (c.address.trim().length < 8) e.address = 'Please enter your full address.';
        if (c.city.trim().length < 2) e.city = 'Please enter your city.';
        if (!c.state) e.state = 'Please choose your state.';
        if (!/^[1-9]\d{5}$/.test(c.pincode.trim())) e.pincode = 'Please enter a valid 6-digit pincode.';
        return e;
    }

    function success(order) {
        storage.remove('vg-cart');
        VG.cartCount();
        const first = order.customerName.split(' ')[0];
        $('#checkout-success').innerHTML = `
            <div class="success-icon"><i class="fas fa-check"></i></div>
            <h2 style="justify-content:center;font-size:1.6rem">Thank you, ${esc(first)}!</h2>
            <p style="color:var(--muted)">Your order has been placed successfully${order.paymentMethod === 'cod' ? '. Please keep ' + rupee(order.total) + ' ready at delivery.' : ' and payment received.'}</p>
            <div class="order-num">${esc(order.orderNumber)}</div>
            <p style="color:var(--muted);font-size:.9rem;margin-bottom:1.4rem">Save this order number to track your delivery. ${form.elements.email.value ? 'A confirmation has been sent to your email.' : ''}</p>
            <div style="text-align:left">${orderCard(order)}</div>
            <div style="display:flex;gap:.8rem;justify-content:center;flex-wrap:wrap;margin-top:1.6rem">
                <a class="btn btn-primary" href="track.html?order=${encodeURIComponent(order.orderNumber)}">Track Order</a>
                <a class="btn btn-outline" href="index.html#shop">Continue Shopping</a>
            </div>`;
        show('checkout-success');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function loadRazorpay() {
        if (window.Razorpay) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.onload = resolve;
            s.onerror = () => reject(new Error('Could not load the payment window. Please check your internet connection and try again.'));
            document.head.appendChild(s);
        });
    }

    let pendingPayment = null; // keeps the Razorpay order so "Retry payment" doesn't create a duplicate

    function openRazorpay(rzp, order) {
        return new Promise((resolve, reject) => {
            const checkout = new window.Razorpay({
                key: rzp.key,
                amount: rzp.amount,
                currency: rzp.currency,
                order_id: rzp.orderId,
                name: 'Village Gold',
                description: `Order ${order.orderNumber}`,
                image: location.origin + '/assets/img/logo.png',
                prefill: rzp.prefill,
                notes: { order_number: order.orderNumber },
                theme: { color: '#7a4a26' },
                handler: async resp => {
                    try {
                        const { order: paid } = await api('/orders/verify', resp);
                        resolve(paid);
                    } catch (err) { reject(err); }
                },
                modal: { ondismiss: () => reject(Object.assign(new Error('Payment was cancelled. Your order is saved, so you can try paying again.'), { dismissed: true })) }
            });
            checkout.on('payment.failed', r => {
                toast(r.error?.description || 'Payment failed. Please try again.', 'fa-circle-exclamation');
            });
            checkout.open();
        });
    }

    form.addEventListener('submit', async e => {
        e.preventDefault();
        alertBox($('#form-alert'));
        const customer = Object.fromEntries(['name', 'phone', 'email', 'address', 'city', 'state', 'pincode', 'notes'].map(k => [k, form.elements[k].value.trim()]));
        const errs = localErrors(customer);
        showFieldErrors(form, errs);
        if (Object.keys(errs).length) return alertBox($('#form-alert'), 'error', 'Please check the highlighted fields.');

        storage.set('vg-address', { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address, city: customer.city, state: customer.state, pincode: customer.pincode });
        const method = paymentMethod();
        placeBtn.disabled = true;
        const label = placeBtn.innerHTML;
        placeBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Please wait…';

        try {
            if (method === 'online' && pendingPayment) {
                await loadRazorpay();
                return success(await openRazorpay(pendingPayment.razorpay, pendingPayment.order));
            }
            const res = await api('/orders', { customer, items: cart, coupon: couponCode, paymentMethod: method });
            if (method === 'cod') return success(res.order);

            pendingPayment = res;
            await loadRazorpay();
            success(await openRazorpay(res.razorpay, res.order));
        } catch (err) {
            if (err.fields) showFieldErrors(form, err.fields);
            alertBox($('#form-alert'), err.dismissed ? 'warn' : 'error', err.message);
            if (err.status === 409) refreshQuote();
            $('#form-alert').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } finally {
            if (!$('#checkout-main').hidden) {
                placeBtn.disabled = false;
                placeBtn.innerHTML = pendingPayment ? '<i class="fas fa-rotate-right"></i> Retry Payment' : label;
            }
        }
    });

    // If the customer edits the cart-affecting fields after a pending payment, start fresh
    form.addEventListener('change', e => {
        if (pendingPayment && e.target.name !== 'payment') return;
        if (pendingPayment && e.target.name === 'payment' && paymentMethod() === 'cod') pendingPayment = null;
    });
});
