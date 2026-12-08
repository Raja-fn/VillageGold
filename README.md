# Village Gold: Online Store

A complete D2C store for Village Gold: storefront, checkout with Razorpay + Cash on Delivery, order tracking, admin panel, emails and legal pages.

```
Frontend/   Website pages, styles, images (served by the backend)
Backend/    Node.js server: API, database, admin panel (/admin)
Dockerfile  One-container deployment
```

## Run on your computer

Requires **Node.js 22.5 or newer**.

```bash
cd Backend
npm install
npm start
```

Open **http://localhost:3000** for the store and **http://localhost:3000/admin** for the admin panel. The admin password is `ADMIN_PASSWORD` in `Backend/.env`.

Run the automated tests with `npm test`.

## What's included

| Area | Details |
|---|---|
| Storefront | Product grid with sizes, quick view, search, cart drawer. Prices load live from the database |
| Checkout | Address form, coupon codes, free-shipping rule, **Razorpay** (UPI/cards/netbanking) and **Cash on Delivery** |
| Security | All prices calculated on the server, payment signatures verified, rate limiting, security headers, signed admin session |
| Orders | Unique order numbers, stock deducted on confirmation (returned if cancelled), order tracking page |
| Admin (`/admin`) | Dashboard, orders (search, filter, status, courier/tracking, packing slip, CSV export), prices/MRP/stock, coupons, messages, subscribers |
| Emails | Order confirmation to customer, new-order alert to you, shipped/delivered/cancelled updates (needs SMTP) |
| Legal pages | Shipping, Refund, Privacy (DPDP Act), Terms, Contact with Grievance Officer: needed for Razorpay approval |
| SEO | Meta tags, `robots.txt`, `sitemap.xml`, 404 page |

## Go-live checklist

### 1. Business details (required by law and by Razorpay)
- [ ] Replace every **yellow-highlighted placeholder** in `Frontend/terms.html`, `privacy-policy.html` and `contact.html`: registered business name, address, Grievance Officer, city for jurisdiction
- [ ] Add your **FSSAI licence number** (mandatory for selling food in India) and **GSTIN** in the footers of `index.html` and the sub-pages
- [ ] Replace the demo phone `+91 98765 43210`, `namaste@villagegold.com` and the WhatsApp number (`WHATSAPP_NUMBER` in `.env`, plus links in the HTML)
- [ ] Replace sample reviews, ratings and the "1000+ families" figure with real ones (or remove them)
- [ ] Check prices, MRP and stock in **Admin → Products & Stock**

### 2. Razorpay (online payments)
1. Sign up at razorpay.com and complete KYC (PAN, bank account, business proof, website URL).
2. **Settings → API Keys** → generate **Test** keys and put them in `.env` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`). Place a test order.
3. **Settings → Webhooks** → add `https://YOUR-DOMAIN/api/razorpay/webhook`, events `payment.captured`, `payment.failed`, `order.paid`, and put the secret in `RAZORPAY_WEBHOOK_SECRET`. This confirms orders even if a customer closes the tab after paying.
4. After approval, swap in the **Live** keys.

### 3. Email notifications
Fill the `SMTP_*` settings in `.env`. Easiest options: Zoho Mail (free with your domain), Brevo (free tier) or Gmail with an App Password. Set `ADMIN_EMAIL` to receive new-order alerts.

### 4. Hosting

The app is a single Node server with a SQLite database file, so it needs a host with a **persistent disk**.

**Option A: Render / Railway (easiest)**
1. Push this folder to a private GitHub repository.
2. Create a new *Web Service* from the repo using the **Dockerfile**.
3. Add a **persistent disk** mounted at `/app/Backend/data` (otherwise orders are lost on every deploy).
4. Add all `.env` values as environment variables, with `NODE_ENV=production` and `SITE_URL=https://your-domain`.
5. Connect your domain and enable HTTPS (automatic on both).

**Option B: VPS (DigitalOcean, Hostinger VPS, AWS Lightsail)**
```bash
docker build -t villagegold .
docker run -d --name villagegold --restart unless-stopped -p 3000:3000 \
  --env-file Backend/.env -v villagegold-data:/app/Backend/data villagegold
```
Put Nginx or Caddy in front for HTTPS.

### 5. After launch
- [ ] Update the domain in `Frontend/robots.txt` and `Frontend/sitemap.xml`, then submit the sitemap in Google Search Console
- [ ] Back up `Backend/data/villagegold.db` regularly (daily copy to cloud storage)
- [ ] Place one real order end to end (online + COD) and cancel/refund it from the Razorpay dashboard

## Production settings (`Backend/.env`)

See `Backend/.env.example` for every option. In production the server **refuses to start** without a strong `ADMIN_PASSWORD` (10+ chars) and `SESSION_SECRET` (32+ chars). Never commit `.env`.

## Notes
- The database uses Node's built-in SQLite (`node:sqlite`), so there's nothing extra to install. Node still labels this module "experimental"; it is stable for this workload, but keep Node on version 22 or newer and keep backups.
- To change product photos, replace the files in `Frontend/assets/img/` with the same names (square `*.jpg` for cards, `*-wide.jpg` for banners).
