const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const seedProducts = require('./seed');

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
const db = new DatabaseSync(config.dbFile);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS products (
    id           TEXT PRIMARY KEY,
    category     TEXT NOT NULL,
    name         TEXT NOT NULL,
    sub          TEXT NOT NULL DEFAULT '',
    description  TEXT NOT NULL DEFAULT '',
    highlights   TEXT NOT NULL DEFAULT '[]',
    image        TEXT NOT NULL,
    image_wide   TEXT NOT NULL,
    rating       REAL NOT NULL DEFAULT 5,
    tag_text     TEXT,
    tag_cls      TEXT,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS variants (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    size        TEXT NOT NULL,
    price       INTEGER NOT NULL,
    mrp         INTEGER NOT NULL,
    stock       INTEGER NOT NULL DEFAULT 100,
    sku         TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    active      INTEGER NOT NULL DEFAULT 1,
    UNIQUE (product_id, size)
);

CREATE TABLE IF NOT EXISTS coupons (
    code            TEXT PRIMARY KEY,
    percent_off     INTEGER NOT NULL,
    min_order       INTEGER NOT NULL DEFAULT 0,
    max_discount    INTEGER,
    first_order_only INTEGER NOT NULL DEFAULT 0,
    active          INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number        TEXT NOT NULL UNIQUE,
    customer_name       TEXT NOT NULL,
    phone               TEXT NOT NULL,
    email               TEXT,
    address             TEXT NOT NULL,
    city                TEXT NOT NULL,
    state               TEXT NOT NULL,
    pincode             TEXT NOT NULL,
    notes               TEXT,
    items               TEXT NOT NULL,
    subtotal            INTEGER NOT NULL,
    discount            INTEGER NOT NULL DEFAULT 0,
    coupon_code         TEXT,
    shipping            INTEGER NOT NULL DEFAULT 0,
    cod_fee             INTEGER NOT NULL DEFAULT 0,
    total               INTEGER NOT NULL,
    payment_method      TEXT NOT NULL CHECK (payment_method IN ('cod', 'online')),
    payment_status      TEXT NOT NULL DEFAULT 'pending',
    status              TEXT NOT NULL DEFAULT 'pending_payment',
    razorpay_order_id   TEXT,
    razorpay_payment_id TEXT,
    tracking_number     TEXT,
    courier             TEXT,
    admin_note          TEXT,
    stock_deducted      INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_rzp ON orders(razorpay_order_id);

CREATE TABLE IF NOT EXISTS subscribers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    email       TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    email       TEXT,
    phone       TEXT,
    message     TEXT NOT NULL,
    handled     INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

/* Seed products & coupons the first time the database is created. */
const productCount = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
if (productCount === 0) {
    const insP = db.prepare(`INSERT INTO products (id, category, name, sub, description, highlights, image, image_wide, rating, tag_text, tag_cls, sort_order)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insV = db.prepare(`INSERT INTO variants (product_id, size, price, mrp, stock, sku, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    transaction(() => {
        seedProducts.forEach((p, i) => {
            insP.run(p.id, p.category, p.name, p.sub, p.description, JSON.stringify(p.highlights), p.image, p.imageWide,
                p.rating, p.tag?.text ?? null, p.tag?.cls ?? null, i);
            p.variants.forEach((v, j) => insV.run(p.id, v.size, v.price, v.mrp, v.stock ?? 100, v.sku ?? null, j));
        });
        db.prepare(`INSERT OR IGNORE INTO coupons (code, percent_off, min_order, max_discount, first_order_only) VALUES ('VILLAGE10', 10, 0, 500, 1)`).run();
    });
    console.log(`[db] Seeded ${seedProducts.length} products.`);
}

/** Run fn inside a transaction; rolls back if it throws. */
function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }
}

module.exports = { db, transaction };
