const nodemailer = require('nodemailer');
const config = require('../config');

let transporter = null;
if (config.smtp.host && config.smtp.user) {
    transporter = nodemailer.createTransport({
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.port === 465,
        auth: { user: config.smtp.user, pass: config.smtp.pass }
    });
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupee = n => '₹' + Number(n).toLocaleString('en-IN');

async function send({ to, subject, html, text }) {
    if (!to) return;
    if (!transporter) {
        console.log(`[mail] (SMTP not configured) Would send "${subject}" to ${to}`);
        return;
    }
    try {
        await transporter.sendMail({ from: config.smtp.from, to, subject, html, text });
    } catch (err) {
        console.error('[mail] Failed to send email:', err.message);
    }
}

function orderTable(order) {
    const items = JSON.parse(order.items);
    const rows = items.map(i => `<tr><td style="padding:6px 0">${esc(i.name)} (${esc(i.size)}) × ${i.qty}</td><td style="text-align:right">${rupee(i.lineTotal)}</td></tr>`).join('');
    const extra = [
        ['Subtotal', rupee(order.subtotal)],
        ...(order.discount ? [[`Discount${order.coupon_code ? ' (' + esc(order.coupon_code) + ')' : ''}`, '−' + rupee(order.discount)]] : []),
        ['Shipping', order.shipping ? rupee(order.shipping) : 'FREE'],
        ...(order.cod_fee ? [['COD fee', rupee(order.cod_fee)]] : []),
        ['<strong>Total</strong>', `<strong>${rupee(order.total)}</strong>`]
    ].map(([k, v]) => `<tr><td style="padding:4px 0;color:#555">${k}</td><td style="text-align:right">${v}</td></tr>`).join('');
    return `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}<tr><td colspan="2"><hr style="border:none;border-top:1px solid #eee"></td></tr>${extra}</table>`;
}

function wrap(title, body) {
    return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#2b2118">
        <div style="background:#2f4a3a;color:#fff;padding:18px 24px;border-radius:10px 10px 0 0"><strong style="font-size:18px">Village Gold</strong></div>
        <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 10px 10px">
        <h2 style="margin-top:0;color:#5a3519">${title}</h2>${body}
        <p style="color:#888;font-size:12px;margin-top:24px">Questions? Reply to this email or WhatsApp us at +${esc(config.whatsappNumber)}.</p>
        </div></div>`;
}

function orderConfirmed(order) {
    const payment = order.payment_method === 'cod' ? 'Cash on Delivery' : 'Paid online';
    const html = wrap(`Thank you, ${esc(order.customer_name.split(' ')[0])}! Your order is confirmed.`, `
        <p>Order <strong>${esc(order.order_number)}</strong> · ${payment}</p>
        ${orderTable(order)}
        <p style="margin-top:18px"><strong>Delivering to:</strong><br>${esc(order.customer_name)}<br>${esc(order.address)}<br>${esc(order.city)}, ${esc(order.state)} - ${esc(order.pincode)}<br>${esc(order.phone)}</p>
        <p><a href="${config.siteUrl}/track.html?order=${encodeURIComponent(order.order_number)}" style="color:#7a4a26">Track your order</a></p>`);

    send({ to: order.email, subject: `Order ${order.order_number} confirmed · Village Gold`, html });
    send({
        to: config.adminEmail,
        subject: `🛒 New order ${order.order_number} · ${rupee(order.total)} (${payment})`,
        html: wrap(`New order ${esc(order.order_number)}`, `<p>${esc(order.customer_name)} · ${esc(order.phone)} · ${esc(order.email || '-')}</p>${orderTable(order)}<p>${esc(order.address)}, ${esc(order.city)}, ${esc(order.state)} - ${esc(order.pincode)}</p>${order.notes ? `<p><em>Note: ${esc(order.notes)}</em></p>` : ''}<p><a href="${config.siteUrl}/admin">Open admin panel</a></p>`)
    });
}

function orderStatusChanged(order) {
    const labels = { shipped: 'has been shipped', delivered: 'has been delivered', cancelled: 'has been cancelled' };
    if (!labels[order.status]) return;
    const tracking = order.status === 'shipped' && order.tracking_number
        ? `<p>Courier: <strong>${esc(order.courier || '-')}</strong><br>Tracking number: <strong>${esc(order.tracking_number)}</strong></p>` : '';
    send({
        to: order.email,
        subject: `Your order ${order.order_number} ${labels[order.status]} · Village Gold`,
        html: wrap(`Your order ${labels[order.status]}`, `<p>Order <strong>${esc(order.order_number)}</strong></p>${tracking}${orderTable(order)}`)
    });
}

function contactMessage(msg) {
    send({
        to: config.adminEmail,
        subject: `New message from ${msg.name} · Village Gold website`,
        html: wrap('New contact message', `<p><strong>${esc(msg.name)}</strong> · ${esc(msg.email || '-')} · ${esc(msg.phone || '-')}</p><p style="white-space:pre-wrap">${esc(msg.message)}</p>`)
    });
}

module.exports = { orderConfirmed, orderStatusChanged, contactMessage, enabled: () => Boolean(transporter) };
