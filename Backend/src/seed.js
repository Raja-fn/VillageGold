/*
 * Initial catalogue. This is only used the FIRST time the database is created.
 * After that, change prices, MRP and stock from the admin panel (/admin).
 */
module.exports = [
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
            { size: '250 ml', price: 449, mrp: 549, sku: 'VG-GHEE-250' },
            { size: '500 ml', price: 849, mrp: 999, sku: 'VG-GHEE-500' },
            { size: '1 L', price: 1599, mrp: 1899, sku: 'VG-GHEE-1000' }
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
            { size: '500 ml', price: 229, mrp: 279, sku: 'VG-OIL-500' },
            { size: '1 L', price: 390, mrp: 470, sku: 'VG-OIL-1000' },
            { size: '5 L', price: 1849, mrp: 2250, sku: 'VG-OIL-5000' }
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
            { size: '5 kg', price: 329, mrp: 375, sku: 'VG-ATTA-5' },
            { size: '10 kg', price: 629, mrp: 730, sku: 'VG-ATTA-10' }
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
            { size: '500 g', price: 249, mrp: 299, sku: 'VG-PICKLE-500' }
        ]
    }
];
