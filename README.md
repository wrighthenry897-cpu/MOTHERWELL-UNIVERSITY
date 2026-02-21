# Nursing University Application (demo)

This is a small demo app that shows a Nursing University application flow with payments via Paystack (test mode).

Quick start

1. Install dependencies

```bash
cd nursing-university-app
npm install
```

2. Create `.env` from `.env.example` and fill your Paystack test keys (get from Paystack Dashboard)

3. Start the server

```bash
npm run dev
# or
npm start
```

4. Open http://localhost:3000

Paystack Setup
- Sign up at https://dashboard.paystack.com
- Go to Settings > API Keys and copy your test keys (`sk_test_...` and `pk_test_...`)
- Add them to `.env` as `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY`
- Configure webhook in Paystack Dashboard: Settings > Webhooks, point to `/webhook` and use test secret from `.env`

Notes
- This uses Paystack in test mode (Nigeria). Amounts are in Naira (NGN).
- All applications and payments are stored in `data/applications.json`.
- Test card: 4084084084084081, pin: 123456, otp: 123456 (Paystack test card)

Admin & Webhooks
- Admin panel: open `/admin.html` and provide `ADMIN_TOKEN` as the `x-admin-token` value to load applications.
- Webhooks: configure your Paystack webhook to point to `/webhook`. The server verifies signatures and updates application status on `charge.success`.

Email notifications
- Configure SMTP settings in `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `FROM_EMAIL`). For development you can use Mailtrap or Ethereal.
- The server sends a confirmation email when an application is submitted and sends payment receipts to applicants and the admin after successful payments (via Paystack webhook).

SendGrid (optional)
- You can use SendGrid instead of SMTP by setting `SENDGRID_API_KEY` and `SENDGRID_FROM` in `.env`.
- If `SENDGRID_API_KEY` is present the server prefers SendGrid; it falls back to SMTP when SendGrid fails or is not configured.
- To get started, create an API key in SendGrid, set it in `.env`, then restart the server.

