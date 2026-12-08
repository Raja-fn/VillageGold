const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const config = require('./src/config');
require('./src/db');
const { router: publicRouter, webhook } = require('./src/routes/public');
const adminRouter = require('./src/routes/admin');
const { HttpError } = require('./src/lib/validate');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind Render/Railway/Nginx so rate limits see the real IP

app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            'default-src': ["'self'"],
            'script-src': ["'self'", 'https://checkout.razorpay.com'],
            'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
            'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
            'img-src': ["'self'", 'data:', 'https:'],
            'connect-src': ["'self'", 'https://*.razorpay.com'],
            'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
            'form-action': ["'self'"],
            'upgrade-insecure-requests': config.isProd ? [] : null
        }
    },
    crossOriginEmbedderPolicy: false
}));
app.use(compression());

// Razorpay webhook needs the raw body to check its signature, so it goes before express.json()
app.post('/api/razorpay/webhook', express.raw({ type: 'application/json', limit: '100kb' }), webhook);

app.use(express.json({ limit: '30kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api', publicRouter);
app.use('/api/admin', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, adminRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Admin panel UI
app.use('/admin', express.static(path.join(__dirname, 'admin'), { index: 'index.html' }));

// Storefront
app.use(express.static(config.frontendDir, {
    extensions: ['html'],
    setHeaders(res, filePath) {
        if (/\.(jpg|jpeg|png|webp|svg|woff2?)$/i.test(filePath)) res.set('Cache-Control', 'public, max-age=604800');
        else if (/\.(css|js)$/i.test(filePath)) res.set('Cache-Control', 'public, max-age=3600');
        else res.set('Cache-Control', 'no-cache');
    }
}));

const notFoundPage = path.join(config.frontendDir, '404.html');
app.use((req, res) => {
    res.status(404);
    if (req.accepts('html') && fs.existsSync(notFoundPage)) return res.sendFile(notFoundPage);
    res.type('txt').send('Not found');
});

// Errors → JSON
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, fields: err.details });
    console.error('[error]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

if (require.main === module) {
    app.listen(config.port, () => {
        console.log(`Village Gold running at http://localhost:${config.port}`);
        console.log(`  Admin panel:   http://localhost:${config.port}/admin`);
        console.log(`  Online pay:    ${config.razorpayEnabled ? 'Razorpay ON' : 'OFF (add RAZORPAY keys to .env)'}`);
        console.log(`  Cash on Del.:  ${config.codEnabled ? 'ON' : 'OFF'}`);
        console.log(`  Emails:        ${require('./src/lib/mailer').enabled() ? 'ON' : 'OFF (add SMTP settings to .env)'}`);
        if (!config.adminPassword) console.log('  ⚠ ADMIN_PASSWORD not set: admin login is disabled.');
    });
}

module.exports = app;
