This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Telegram cashflow bot API

Routes under `/api/bot/*` are used by the Telegram cashflow bot (kipacode/Cashflow-Assistant,
spec in its `docs/anfielnet-api.md`). They skip the admin login and instead require
`Authorization: Bearer <BOT_API_KEY>`. Set the same random value as `BOT_API_KEY` in Vercel and
in the bot's environment; when `BOT_API_KEY` is unset every bot request gets `401`.

| Route | Purpose |
| --- | --- |
| `GET /api/bot/customers/search?q=` | find customers by name, address, area number or id |
| `GET /api/bot/customers/:id/bills` | unpaid months (oldest first) and last paid month |
| `POST /api/bot/customers/:id/pay` | pay one or more consecutive months in one payment |
| `GET /api/bot/payments/:id/receipt` | WhatsApp receipt text from the Reminders page template |
| `GET /api/bot/payments?from=&to=` | payments by date, web and bot (for later sync) |
| `GET /api/bot/bills/summary?period=` | paid / unpaid invoice counts for a month |

Bot payments are stored in `bot_payments` (one row per payment, with its idempotency key) and
linked from each `payments` row through `bot_payment_id`; web payments leave it empty.
