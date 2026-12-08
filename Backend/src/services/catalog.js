const { db } = require('../db');

/** Products with their variants, in the shape the storefront expects. */
function listProducts({ includeInactive = false } = {}) {
    const products = db.prepare(`SELECT * FROM products ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, name`).all();
    const variants = db.prepare(`SELECT * FROM variants ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, id`).all();

    return products.map(p => ({
        id: p.id,
        category: p.category,
        name: p.name,
        sub: p.sub,
        description: p.description,
        highlights: JSON.parse(p.highlights || '[]'),
        image: p.image,
        imageWide: p.image_wide,
        rating: p.rating,
        tag: p.tag_text ? { text: p.tag_text, cls: p.tag_cls || 'tag-hot' } : null,
        active: Boolean(p.active),
        variants: variants
            .filter(v => v.product_id === p.id)
            .map(v => ({
                id: v.id,
                size: v.size,
                price: v.price,
                mrp: v.mrp,
                inStock: v.stock > 0,
                ...(includeInactive ? { stock: v.stock, sku: v.sku, active: Boolean(v.active) } : {})
            }))
    })).filter(p => includeInactive || p.variants.length > 0);
}

function findVariant(productId, size) {
    return db.prepare(`
        SELECT v.*, p.name AS product_name, p.image AS product_image
        FROM variants v JOIN products p ON p.id = v.product_id
        WHERE v.product_id = ? AND v.size = ? AND v.active = 1 AND p.active = 1
    `).get(productId, size);
}

module.exports = { listProducts, findVariant };
