import { prisma } from "@/lib/db";
import { botError, botRoute } from "@/lib/bot/http";
import { invoicePeriod, isDate, toWibIso } from "@/lib/bot/billing";

export const dynamic = "force-dynamic";

/**
 * GET /api/bot/payments?from=2026-12-01&to=2026-12-31 (Phase 5.1)
 * Bot payments are listed once each. Web payments are grouped per customer,
 * payment date and method, the way bulk pay records several months at once.
 */
export const GET = botRoute(async (req: Request) => {
    const sp = new URL(req.url).searchParams;
    const from = sp.get("from");
    const to = sp.get("to");
    if (!isDate(from) || !isDate(to) || from > to) {
        return botError(400, "invalid_request", "from and to must be YYYY-MM-DD, from <= to");
    }
    // Payment dates are stored like the web app's date input: new Date("YYYY-MM-DD").
    const start = new Date(from);
    const end = new Date(new Date(to).getTime() + 24 * 60 * 60 * 1000);

    const rows = await prisma.payment.findMany({
        where: { paidAt: { gte: start, lt: end } },
        include: { invoice: { include: { customer: true } } },
        orderBy: [{ paidAt: "asc" }, { id: "asc" }],
    });

    type Out = {
        payment_id: string;
        customer_id: string;
        customer_name: string;
        periods: string[];
        amount: number;
        method: string;
        paid_at: string;
        created_via: "telegram_bot" | "web";
    };
    const groups = new Map<string, Out>();
    for (const p of rows) {
        const groupKey = p.botPaymentId !== null
            ? `bot:${p.botPaymentId}`
            : `web:${p.invoice.customerId}:${p.paidAt.getTime()}:${p.method ?? ""}`;
        let g = groups.get(groupKey);
        if (!g) {
            g = {
                payment_id: p.botPaymentId !== null ? String(p.botPaymentId) : `web_${p.id}`,
                customer_id: String(p.invoice.customerId),
                customer_name: p.invoice.customer.name,
                periods: [],
                amount: 0,
                method: p.method ?? "cash",
                paid_at: toWibIso(p.paidAt),
                created_via: p.botPaymentId !== null ? "telegram_bot" : "web",
            };
            groups.set(groupKey, g);
        }
        g.periods.push(invoicePeriod(p.invoice));
        g.amount += p.amount;
    }
    const payments = [...groups.values()].map(g => ({ ...g, periods: g.periods.sort() }));
    return Response.json({ payments });
});
