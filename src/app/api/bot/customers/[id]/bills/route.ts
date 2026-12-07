import { prisma } from "@/lib/db";
import { botError, botRoute, parseId } from "@/lib/bot/http";
import { invoicePeriod, monthlyFee, splitInvoices, toBotCustomer, toWibIso } from "@/lib/bot/billing";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/bot/customers/:id/bills — unpaid months (oldest first) and the last paid month. */
export const GET = botRoute(async (_req: Request, { params }: Ctx) => {
    const id = parseId((await params).id);
    const customer = id === null ? null : await prisma.customer.findUnique({
        where: { id },
        include: {
            plan: true,
            invoices: { include: { payment: true } },
        },
    });
    if (!customer) return botError(404, "not_found", "customer not found");

    const { unpaid, lastPaid } = splitInvoices(customer.invoices);

    return Response.json({
        customer: toBotCustomer(customer),
        monthly_fee: monthlyFee(customer),
        unpaid: unpaid.map(inv => ({ period: invoicePeriod(inv), amount: inv.total })),
        last_paid: lastPaid
            ? {
                period: invoicePeriod(lastPaid),
                paid_at: toWibIso(lastPaid.paidDate ?? lastPaid.payment?.paidAt ?? lastPaid.updatedAt),
            }
            : null,
    });
});
