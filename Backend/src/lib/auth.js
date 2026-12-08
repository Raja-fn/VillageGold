/* Stateless signed-cookie session for the single admin account. */
const crypto = require('crypto');
const config = require('../config');

const COOKIE = 'vg_admin';
const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const sign = payload => crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');

function safeEqual(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function checkPassword(input) {
    if (!config.adminPassword) return false;
    // Compare hashes so the comparison time doesn't depend on length
    const h = s => crypto.createHash('sha256').update(String(s)).digest();
    return crypto.timingSafeEqual(h(input), h(config.adminPassword));
}

function issue(res) {
    const payload = `admin.${Date.now() + TTL_MS}`;
    res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.isProd,
        maxAge: TTL_MS,
        path: '/'
    });
}

function clear(res) {
    res.clearCookie(COOKIE, { path: '/' });
}

function readCookie(req) {
    const header = req.headers.cookie || '';
    const match = header.split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
    return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : null;
}

function isAuthed(req) {
    const token = readCookie(req);
    if (!token) return false;
    const i = token.lastIndexOf('.');
    const payload = token.slice(0, i);
    const sig = token.slice(i + 1);
    if (!safeEqual(sign(payload), sig)) return false;
    const expires = Number(payload.split('.')[1]);
    return Number.isFinite(expires) && expires > Date.now();
}

function requireAdmin(req, res, next) {
    if (isAuthed(req)) return next();
    res.status(401).json({ error: 'Please log in.' });
}

module.exports = { checkPassword, issue, clear, isAuthed, requireAdmin };
