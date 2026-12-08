/* ==========================================================================
   Village Gold storefront
   --------------------------------------------------------------------------
   When the site runs on the backend server, products, prices and store
   settings are loaded live from /api (edit them in the admin panel).
   The values below are only a fallback, e.g. if index.html is opened
   straight from disk.
   ========================================================================== */

let WHATSAPP_NUMBER = '919876543210';  // country code + number, no "+"
let FREE_SHIPPING_AT = 999;            // ₹
let SHIPPING_FEE = 79;                 // ₹ charged below the free-shipping threshold
let API_ONLINE = false;                // true once the backend answers

let PRODUCTS = [
    {
        id: 'ghee',
        category: 'ghee',
        name: 'Village Gold Premium Desi Ghee',
        sub: 'Traditional slow-cooked ghee',
        image: 'assets/img/ghee.jpg',
        imageWide: 'assets/img/ghee-wide.jpg',
        rating: 4.9,
        tag: { text: 'Best Seller', cls: 'tag-hot' },
        description: 'Granular, golden ghee slow-cooked in small batches the traditional way. Rich aroma, deep flavour and nothing added.',
        highlights: ['Slow-cooked in small batches', 'Naturally granular (danedar) texture', 'High smoke point, great for tadka & frying', 'No preservatives or colours'],
        variants: [
            { size: '250 ml', price: 449, mrp: 549 },
            { size: '500 ml', price: 849, mrp: 999 },
            { size: '1 L', price: 1599, mrp: 1899 }
        ]
    },
    {
        id: 'oil',
        category: 'oil',
        name: 'Natural Cold Pressed Oil',
        sub: 'Wood-pressed, unrefined',
        image: 'assets/img/oil.jpg',
        imageWide: 'assets/img/oil-wide.jpg',
        rating: 4.8,
        tag: { text: 'Trending', cls: 'tag-new' },
        description: 'Pressed slowly from whole seeds without heat or chemicals, so the natural nutrients, aroma and colour are kept.',
        highlights: ['Extracted without heat', 'Unrefined & chemical-free', 'Rich natural aroma', 'Ideal for everyday Indian cooking'],
        variants: [
            { size: '500 ml', price: 229, mrp: 279 },
            { size: '1 L', price: 390, mrp: 470 },
            { size: '5 L', price: 1849, mrp: 2250 }
        ]
    },
    {
        id: 'atta',
        category: 'atta',
        name: 'Natural Chakki Atta',
        sub: '100% whole wheat flour',
        image: 'assets/img/atta.jpg',
        imageWide: 'assets/img/atta-wide.jpg',
        rating: 4.8,
        tag: { text: 'Must Try', cls: 'tag-hot' },
        description: '100% whole wheat ground slowly on traditional stone chakkis. The bran and fibre stay in, for softer, healthier rotis.',
        highlights: ['Stone-ground (chakki) wheat', 'Bran & fibre retained', 'Softer rotis that stay fresh longer', 'No maida, no additives'],
        variants: [
            { size: '5 kg', price: 329, mrp: 375 },
            { size: '10 kg', price: 629, mrp: 730 }
        ]
    },
    {
        id: 'pickle',
        category: 'pickle',
        name: 'Traditional Mango Pickle',
        sub: 'Aam ka Achaar, handcrafted',
        image: 'assets/img/pickle.jpg',
        imageWide: 'assets/img/pickle.jpg',
        rating: 4.7,
        tag: { text: 'New', cls: 'tag-new' },
        description: 'Raw mangoes sun-dried and slowly matured in spices and oil, just like the achaar made at home every summer.',
        highlights: ['Sun-dried raw mangoes', 'Hand-mixed spices', 'No artificial preservatives', 'Small-batch, homestyle recipe'],
        variants: [
            { size: '500 g', price: 249, mrp: 299 }
        ]
    }
];

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const rupee = n => '₹' + n.toLocaleString('en-IN');
const findProduct = id => PRODUCTS.find(p => p.id === id);
const discount = v => Math.round((1 - v.price / v.mrp) * 100);
const starString = r => '★★★★★'.slice(0, Math.round(r)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(r));

const storage = {
    get(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    },
    set(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
    }
};

let toastTimer;
function toast(message, icon = 'fa-circle-check') {
    const el = $('#toast');
    el.innerHTML = `<i class="fas ${icon}"></i> ${message}`;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ==========================================================================
   Cart (saved in the browser so it survives page reloads)
   ========================================================================== */
const Cart = {
    items: storage.get('vg-cart', []).filter(i => findProduct(i.id)),

    save() { storage.set('vg-cart', this.items); renderCart(); },

    add(id, size, qty = 1) {
        const existing = this.items.find(i => i.id === id && i.size === size);
        if (existing) existing.qty += qty;
        else this.items.push({ id, size, qty });
        this.save();
        const badge = $('#cart-count');
        badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump');
    },
    setQty(index, qty) {
        if (qty <= 0) this.items.splice(index, 1);
        else this.items[index].qty = qty;
        this.save();
    },
    lines() {
        return this.items.map(i => {
            const p = findProduct(i.id);
            const v = p && p.variants.find(x => x.size === i.size);
            return v ? { ...i, product: p, variant: v } : null;
        }).filter(Boolean);
    },
    /** Drop cart lines for products/sizes that no longer exist. */
    prune() {
        const before = this.items.length;
        this.items = this.items.filter(i => findProduct(i.id)?.variants.some(v => v.size === i.size));
        if (this.items.length !== before) storage.set('vg-cart', this.items);
    },
    count() { return this.items.reduce((s, i) => s + i.qty, 0); },
    subtotal() { return this.lines().reduce((s, l) => s + l.variant.price * l.qty, 0); },
    savings() { return this.lines().reduce((s, l) => s + (l.variant.mrp - l.variant.price) * l.qty, 0); }
};

function renderCart() {
    const count = Cart.count();
    const subtotal = Cart.subtotal();
    const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_AT ? 0 : SHIPPING_FEE;

    $('#cart-count').textContent = count;
    $('#cart-title-count').textContent = count ? `(${count} item${count > 1 ? 's' : ''})` : '';

    const remaining = FREE_SHIPPING_AT - subtotal;
    $('#ship-msg').innerHTML = remaining > 0
        ? `Add <strong>${rupee(remaining)}</strong> more for <strong>FREE shipping</strong>`
        : `<i class="fas fa-truck"></i> You've unlocked <strong>FREE shipping!</strong>`;
    $('#ship-bar').style.width = Math.min(100, (subtotal / FREE_SHIPPING_AT) * 100) + '%';

    const list = $('#cart-items');
    if (!count) {
        list.innerHTML = `
            <div class="cart-empty">
                <i class="fas fa-shopping-basket"></i>
                <p>Your cart is empty.</p>
                <a href="#shop" class="btn btn-primary" data-close-cart>Start Shopping</a>
            </div>`;
        $('#cart-foot').hidden = true;
        return;
    }
    $('#cart-foot').hidden = false;
    list.innerHTML = Cart.lines().map((l, idx) => `
        <div class="cart-item">
            <img src="${l.product.image}" alt="${l.product.name}">
            <div>
                <h4>${l.product.name}</h4>
                <div class="variant">${l.variant.size}</div>
                <div class="line-price">${rupee(l.variant.price * l.qty)}</div>
                <button class="remove" data-remove="${idx}">Remove</button>
            </div>
            <div class="qty">
                <button data-dec="${idx}" aria-label="Decrease quantity">−</button>
                <span>${l.qty}</span>
                <button data-inc="${idx}" aria-label="Increase quantity">+</button>
            </div>
        </div>`).join('');

    $('#cart-subtotal').textContent = rupee(subtotal);
    $('#cart-savings').textContent = '−' + rupee(Cart.savings());
    $('#cart-shipping').textContent = shipping ? rupee(shipping) : 'FREE';
    $('#cart-total').textContent = rupee(subtotal + shipping);
}

function checkout() {
    if (!Cart.lines().length) return;
    if (API_ONLINE) { window.location.href = 'checkout.html'; return; }
    whatsappOrder();
}

/* Fallback when the backend isn't reachable: send the order over WhatsApp. */
function whatsappOrder() {
    const lines = Cart.lines();
    if (!lines.length) return;
    const subtotal = Cart.subtotal();
    const shipping = subtotal >= FREE_SHIPPING_AT ? 0 : SHIPPING_FEE;
    const text = [
        'Namaste Village Gold! I would like to order:',
        '',
        ...lines.map((l, i) => `${i + 1}. ${l.product.name} (${l.variant.size}) × ${l.qty} = ${rupee(l.variant.price * l.qty)}`),
        '',
        `Subtotal: ${rupee(subtotal)}`,
        `Shipping: ${shipping ? rupee(shipping) : 'FREE'}`,
        `Total: ${rupee(subtotal + shipping)}`,
        '',
        'Name:',
        'Delivery address:',
        'Pincode:'
    ].join('\n');
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

/* ==========================================================================
   Product grid
   ========================================================================== */
const selectedSize = {}; // product id -> index of chosen variant

function productCard(p, delay) {
    const vi = selectedSize[p.id] ?? 0;
    const v = p.variants[vi];
    return `
    <article class="product-card" data-id="${p.id}" style="animation-delay:${delay}ms">
        <div class="product-media" data-quick="${p.id}">
            <img src="${p.image}" alt="${p.name}" loading="lazy" width="800" height="800">
            <div class="product-tags">
                ${discount(v) > 0 ? `<span class="tag tag-sale">${discount(v)}% off</span>` : ''}
                ${p.tag ? `<span class="tag ${p.tag.cls}">${p.tag.text}</span>` : ''}
            </div>
            <button class="quick-btn" data-quick="${p.id}"><i class="far fa-eye"></i> Quick View</button>
        </div>
        <div class="product-body">
            <div class="product-rating"><span class="stars">${starString(p.rating)}</span> ${p.rating}</div>
            <h3 class="product-title" data-quick="${p.id}">${p.name}</h3>
            <p class="product-sub">${p.sub}</p>
            <div class="size-pills" role="radiogroup" aria-label="Choose size">
                ${p.variants.map((x, i) => `<button class="size-pill ${i === vi ? 'active' : ''}" role="radio" aria-checked="${i === vi}" data-size="${i}">${x.size}</button>`).join('')}
            </div>
            <div class="price-row">
                <span class="price">${rupee(v.price)}</span>
                <span class="mrp">${rupee(v.mrp)}</span>
                <span class="off">Save ${rupee(v.mrp - v.price)}</span>
            </div>
            <button class="add-btn" data-add="${p.id}" ${v.inStock === false ? 'disabled' : ''}>${v.inStock === false ? 'Out of Stock' : '<i class="fas fa-shopping-bag"></i> Add to Cart'}</button>
        </div>
    </article>`;
}

function updateCardPrice(card) {
    const p = findProduct(card.dataset.id);
    const v = p.variants[selectedSize[p.id] ?? 0];
    $('.price', card).textContent = rupee(v.price);
    $('.mrp', card).textContent = rupee(v.mrp);
    $('.off', card).textContent = 'Save ' + rupee(v.mrp - v.price);
    const sale = $('.tag-sale', card);
    if (sale) sale.textContent = discount(v) + '% off';
    const btn = $('.add-btn', card);
    btn.disabled = v.inStock === false;
    btn.innerHTML = v.inStock === false ? 'Out of Stock' : '<i class="fas fa-shopping-bag"></i> Add to Cart';
}

let currentFilter = 'all';
function renderGrid(filter = currentFilter) {
    currentFilter = filter;
    const list = filter === 'all' ? PRODUCTS : PRODUCTS.filter(p => p.category === filter);
    $('#product-grid').innerHTML = list.map((p, i) => productCard(p, i * 70)).join('');
    $$('.filter-tab').forEach(t => {
        const on = t.dataset.filter === filter;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on);
    });
}

/* ==========================================================================
   Panels: mobile menu, cart drawer, modal, search
   ========================================================================== */
const overlay = $('#overlay');
let openPanel = null;
let lastFocus = null;

function showPanel(panel) {
    if (openPanel) hidePanel();
    lastFocus = document.activeElement;
    openPanel = panel;
    panel.classList.add('active');
    panel.setAttribute('aria-hidden', 'false');
    if (panel.matches('.mobile-menu, .cart-drawer')) overlay.classList.add('active');
    document.body.classList.add('no-scroll');
    const focusable = panel.querySelector('input, button');
    if (focusable) setTimeout(() => focusable.focus(), 50);
}

function hidePanel() {
    if (!openPanel) return;
    openPanel.classList.remove('active');
    openPanel.setAttribute('aria-hidden', 'true');
    overlay.classList.remove('active');
    document.body.classList.remove('no-scroll');
    openPanel = null;
    if (lastFocus) lastFocus.focus({ preventScroll: true });
}

function openQuickView(id) {
    const p = findProduct(id);
    if (!p) return;
    let vi = selectedSize[id] ?? 0;
    let qty = 1;
    const content = $('#modal-content');

    const draw = () => {
        const v = p.variants[vi];
        content.innerHTML = `
        <div class="qv">
            <div class="qv-media"><img src="${p.imageWide}" alt="${p.name}"></div>
            <div class="qv-info">
                <div class="product-rating"><span class="stars">${starString(p.rating)}</span> ${p.rating} rating</div>
                <h3 id="qv-title">${p.name}</h3>
                <div class="price-row">
                    <span class="price">${rupee(v.price)}</span>
                    <span class="mrp">${rupee(v.mrp)}</span>
                    <span class="off">${discount(v)}% off</span>
                </div>
                <p class="desc">${p.description}</p>
                <ul>${p.highlights.map(h => `<li><i class="fas fa-leaf"></i>${h}</li>`).join('')}</ul>
                <div>
                    <strong style="font-size:.9rem">Size</strong>
                    <div class="size-pills" style="margin-top:.4rem" role="radiogroup" aria-label="Choose size">
                        ${p.variants.map((x, i) => `<button class="size-pill ${i === vi ? 'active' : ''}" role="radio" aria-checked="${i === vi}" data-qv-size="${i}">${x.size}</button>`).join('')}
                    </div>
                </div>
                <div class="qv-buy">
                    <div class="qty">
                        <button data-qv-dec aria-label="Decrease quantity">−</button>
                        <span>${qty}</span>
                        <button data-qv-inc aria-label="Increase quantity">+</button>
                    </div>
                    <button class="btn btn-primary" data-qv-add ${v.inStock === false ? 'disabled' : ''}>${v.inStock === false ? 'Out of Stock' : '<i class="fas fa-shopping-bag"></i> Add to Cart'}</button>
                </div>
            </div>
        </div>`;
    };

    content.onclick = e => {
        const t = e.target.closest('button');
        if (!t) return;
        if (t.dataset.qvSize !== undefined) { vi = +t.dataset.qvSize; selectedSize[id] = vi; draw(); renderGrid(); }
        else if (t.hasAttribute('data-qv-inc')) { qty++; draw(); }
        else if (t.hasAttribute('data-qv-dec')) { qty = Math.max(1, qty - 1); draw(); }
        else if (t.hasAttribute('data-qv-add') && p.variants[vi].inStock !== false) {
            Cart.add(id, p.variants[vi].size, qty);
            hidePanel();
            toast(`${p.name} (${p.variants[vi].size}) added to cart`);
        }
    };

    draw();
    showPanel($('#quick-modal'));
}

function renderSearch(q) {
    const term = q.trim().toLowerCase();
    const box = $('#search-results');
    if (!term) { box.innerHTML = ''; return; }
    const hits = PRODUCTS.filter(p =>
        [p.name, p.sub, p.category, p.description, ...p.highlights].join(' ').toLowerCase().includes(term));
    box.innerHTML = hits.length
        ? hits.map(p => `
            <button class="search-result" data-search-hit="${p.id}">
                <img src="${p.image}" alt="">
                <span><strong>${p.name}</strong><small>${p.sub} · from ${rupee(p.variants[0].price)}</small></span>
            </button>`).join('')
        : `<p class="search-empty">No products found for "${q.replace(/[<>&"]/g, '')}".</p>`;
}

/* ==========================================================================
   Hero slider
   ========================================================================== */
function initHero() {
    const slides = $$('.hero-slide');
    const dots = $$('.hero-dots button');
    let index = 0, timer;

    const go = i => {
        index = (i + slides.length) % slides.length;
        slides.forEach((s, n) => s.classList.toggle('active', n === index));
        dots.forEach((d, n) => { d.classList.toggle('active', n === index); d.setAttribute('aria-selected', n === index); });
    };
    const play = () => { clearInterval(timer); timer = setInterval(() => go(index + 1), 6000); };

    $('.hero-arrow.next').addEventListener('click', () => { go(index + 1); play(); });
    $('.hero-arrow.prev').addEventListener('click', () => { go(index - 1); play(); });
    dots.forEach((d, n) => d.addEventListener('click', () => { go(n); play(); }));

    const hero = $('.hero');
    hero.addEventListener('mouseenter', () => clearInterval(timer));
    hero.addEventListener('mouseleave', play);

    let startX = null;
    hero.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', e => {
        if (startX === null) return;
        const dx = e.changedTouches[0].clientX - startX;
        if (Math.abs(dx) > 50) { go(index + (dx < 0 ? 1 : -1)); play(); }
        startX = null;
    });

    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
}

/* ==========================================================================
   Boot
   ========================================================================== */
/** Load live products & settings from the backend (silently falls back to the built-in list). */
async function loadFromApi() {
    if (location.protocol === 'file:') return;
    try {
        const [cfg, products] = await Promise.all([
            fetch('/api/config').then(r => { if (!r.ok) throw r; return r.json(); }),
            fetch('/api/products').then(r => { if (!r.ok) throw r; return r.json(); })
        ]);
        if (!Array.isArray(products) || !products.length) return;
        PRODUCTS = products;
        FREE_SHIPPING_AT = cfg.freeShippingAt;
        SHIPPING_FEE = cfg.shippingFee;
        WHATSAPP_NUMBER = cfg.whatsappNumber || WHATSAPP_NUMBER;
        API_ONLINE = true;
        Object.keys(selectedSize).forEach(id => {
            const p = findProduct(id);
            if (!p || selectedSize[id] >= p.variants.length) delete selectedSize[id];
        });
        Cart.prune();
        renderGrid();
        renderCart();
        updateSpotPrice();
        $('#checkout-btn').innerHTML = '<i class="fas fa-lock"></i> Proceed to Checkout';
        $('#whatsapp-order').hidden = false;
    } catch { /* offline: keep fallback data + WhatsApp checkout */ }
}

function updateSpotPrice() {
    const ghee = findProduct('ghee');
    if (ghee) $('#spot-price').innerHTML = `from <strong>${rupee(Math.min(...ghee.variants.map(v => v.price)))}</strong>`;
}

document.addEventListener('DOMContentLoaded', () => {
    renderGrid('all');
    renderCart();
    loadFromApi();
    initHero();
    $('#year').textContent = new Date().getFullYear();

    updateSpotPrice();

    // Header shadow
    const header = $('#header');
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Buttons that open panels
    $('#mobile-menu-btn').addEventListener('click', () => showPanel($('#mobile-menu')));
    $('#close-menu-btn').addEventListener('click', hidePanel);
    $('#cart-btn').addEventListener('click', () => showPanel($('#cart-drawer')));
    $('#close-cart-btn').addEventListener('click', hidePanel);
    $('#close-modal-btn').addEventListener('click', hidePanel);
    $('#search-btn').addEventListener('click', () => { $('#search-input').value = ''; renderSearch(''); showPanel($('#search-overlay')); });
    $('#close-search-btn').addEventListener('click', hidePanel);
    $('#search-input').addEventListener('input', e => renderSearch(e.target.value));
    $('#checkout-btn').addEventListener('click', checkout);
    $('#whatsapp-order').addEventListener('click', whatsappOrder);
    overlay.addEventListener('click', hidePanel);
    $('#quick-modal').addEventListener('click', e => { if (e.target.id === 'quick-modal') hidePanel(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePanel(); });

    // One delegated click handler for the rest of the page
    document.addEventListener('click', e => {
        const el = e.target.closest('[data-add], [data-size], [data-quick], [data-filter], [data-search-hit], [data-inc], [data-dec], [data-remove], [data-close-cart]');
        if (!el) return;

        if (el.dataset.add) {
            const p = findProduct(el.dataset.add);
            const v = p.variants[selectedSize[p.id] ?? 0];
            if (v.inStock === false) return;
            Cart.add(p.id, v.size);
            el.classList.add('added');
            el.innerHTML = '<i class="fas fa-check"></i> Added';
            setTimeout(() => { el.classList.remove('added'); el.innerHTML = '<i class="fas fa-shopping-bag"></i> Add to Cart'; }, 1600);
            toast(`${p.name} (${v.size}) added to cart`);
        } else if (el.dataset.size !== undefined) {
            const card = el.closest('.product-card');
            selectedSize[card.dataset.id] = +el.dataset.size;
            $$('.size-pill', card).forEach(b => {
                const on = b === el;
                b.classList.toggle('active', on);
                b.setAttribute('aria-checked', on);
            });
            updateCardPrice(card);
        } else if (el.dataset.quick) {
            openQuickView(el.dataset.quick);
        } else if (el.dataset.searchHit) {
            openQuickView(el.dataset.searchHit);
        } else if (el.dataset.filter) {
            if (openPanel) hidePanel();
            renderGrid(el.dataset.filter);
            if (!el.classList.contains('filter-tab')) {
                e.preventDefault();
                $('#shop').scrollIntoView({ behavior: 'smooth' });
            }
        } else if (el.dataset.inc !== undefined) {
            const i = +el.dataset.inc; Cart.setQty(i, Cart.items[i].qty + 1);
        } else if (el.dataset.dec !== undefined) {
            const i = +el.dataset.dec; Cart.setQty(i, Cart.items[i].qty - 1);
        } else if (el.dataset.remove !== undefined) {
            Cart.setQty(+el.dataset.remove, 0);
        } else if (el.hasAttribute('data-close-cart')) {
            hidePanel();
        }
    });

    // Close the mobile menu when a normal link inside it is tapped
    $$('.mobile-nav-links a:not([data-filter])').forEach(a => a.addEventListener('click', hidePanel));

    // Newsletter
    $('#newsletter-form').addEventListener('submit', async e => {
        e.preventDefault();
        const form = e.target;
        const email = $('#news-email').value.trim();
        const btn = $('button', form);
        btn.disabled = true;
        try {
            if (API_ONLINE) {
                const res = await fetch('/api/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.error || 'Could not subscribe. Please try again.');
            }
            form.reset();
            toast('Thank you for subscribing! Use code VILLAGE10 on your first order.', 'fa-envelope-circle-check');
        } catch (err) {
            toast(err.message, 'fa-circle-exclamation');
        } finally {
            btn.disabled = false;
        }
    });

    // Highlight the nav link for the section in view
    const navLinks = $$('.desktop-nav > .nav-link, .nav-dropdown > .nav-link');
    const sections = ['home', 'shop', 'process', 'story', 'reviews', 'contact'].map(id => document.getElementById(id));
    const navObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            navLinks.forEach(l => l.classList.toggle('active', l.getAttribute('href') === '#' + entry.target.id));
        });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(s => s && navObserver.observe(s));

    // Fade sections in as they scroll into view
    const revealObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (entry.isIntersecting) { entry.target.classList.add('visible'); revealObserver.unobserve(entry.target); }
        });
    }, { threshold: 0.12 });
    $$('.reveal').forEach(el => revealObserver.observe(el));
});
