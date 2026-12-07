import { prisma } from "@/lib/db";
import { botError, botRoute } from "@/lib/bot/http";
import { currentWibPeriod, isPeriod, parsePeriod } from "@/lib/bot/billing";

export const dynamic = "force-dynamic";

/** GET /api/bot/bills/summary?period=2026-12 — paid / unpaid invoice counts for a month. */
export const GET = botRoute(async (req: Request) => {
    const period = new URL(req.url).searchParams.get("period") ?? currentWibPeriod();
    if (!isPeriod(period)) return botError(400, "invalid_request", "period must be YYYY-MM");

    const { month, year } = parsePeriod(period);
    const groups = await prisma.invoice.groupBy({
        by: ["status"],
        where: { billingMonth: month, billingYear: year },
        _count: { _all: true },
    });
    let paid = 0;
    let unpaid = 0;
    for (const g of groups) {
        if (g.status === "paid") paid += g._count._all;
        else unpaid += g._count._all; // "unpaid" and "overdue"
    }

    return Response.json({ period, paid_count: paid, unpaid_count: unpaid });
});
