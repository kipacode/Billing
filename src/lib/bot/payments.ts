import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { markInvoicesPaid, newInvoiceData } from "@/lib/billing";
import { renderReceipt } from "@/lib/receipt";
import {
    currentWibPeriod,
    invoicePeriod,
    monthlyFee,
    normalizePhone,
    parsePeriod,
    planPayment,
    toWibIso,
} from "./billing";

export type BotResult<T> = { ok: true; body: T } | { ok: false; status: number; code: string; message: string };

export interface PayInput {
    periods: unknown;
    amount: unknown;
    method: unknown;
    date: unknown; // YYYY-MM-DD, validated by the route
    idempotency_key: unknown;
}

const botPaymentInclude = {
    payments: { include: { invoice: true } },
    customer: { include: { plan: true } },
} satisfies Prisma.BotPaymentInclude;

type BotPaymentFull = Prisma.BotPaymentGetPayload<{ include: typeof botPaymentInclude }>;

function sortedInvoices(bp: BotPaymentFull) {
    return bp.payments
        .map(p => p.invoice)
        .sort((a, b) => invoicePeriod(a).localeCompare(invoicePeriod(b)));
}

export function payResult(bp: BotPaymentFull) {
    return {
        payment_id: String(bp.id),
        periods: sortedInvoices(bp).map(invoicePeriod),
        amount: bp.amount,
        paid_at: toWibIso(bp.paidAt),
    };
}

async function findByKey(key: string) {
    return prisma.botPayment.findUnique({ where: { idempotencyKey: key }, include: botPaymentInclude });
}

function replay(bp: BotPaymentFull, customerId: number): BotResult<ReturnType<typeof payResult>> {
    if (bp.customerId !== customerId) {
        return { ok: false, status: 409, code: "idempotency_conflict", message: "idempotency_key was used for another customer" };
    }
    return { ok: true, body: payResult(bp) };
}

/**
 * Records one bot payment covering one or more months, in a single transaction.
 * Uses the same markInvoicesPaid() as the web app's bulk pay.
 */
export async function payMonths(customerId: number, input: PayInput): Promise<BotResult<ReturnType<typeof payResult>>> {
    const key = input.idempotency_key as string;
    const method = input.method as "cash" | "transfer";
    // Same convention as the web app's date input: new Date("YYYY-MM-DD").
    const paidAt = new Date(input.date as string);

    const existing = await findByKey(key);
    if (existing) return replay(existing, customerId);

    try {
        const id = await prisma.$transaction(
            async tx => {
                const customer = await tx.customer.findUnique({
                    where: { id: customerId },
                    include: { plan: true, invoices: true },
                });
                if (!customer) {
                    return { ok: false as const, status: 404, code: "not_found", message: "customer not found" };
                }

                const plan = planPayment({
                    invoices: customer.invoices,
                    fee: monthlyFee(customer),
                    periods: input.periods,
                    amount: input.amount,
                    currentPeriod: currentWibPeriod(),
                });
                if (!plan.ok) return plan;

                const bp = await tx.botPayment.create({
                    data: { idempotencyKey: key, customerId, amount: plan.total, method, paidAt },
                });

                const invoiceIds = [...plan.payInvoiceIds];
                for (const p of plan.createPeriods) {
                    const { month, year } = parsePeriod(p);
                    const inv = await tx.invoice.create({ data: newInvoiceData(customer, month, year) });
                    invoiceIds.push(inv.id);
                }

                await markInvoicesPaid(tx, invoiceIds, paidAt, method, bp.id);
                return { ok: true as const, id: bp.id };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
        );

        if (!id.ok) return id;
        const bp = await prisma.botPayment.findUniqueOrThrow({ where: { id: id.id }, include: botPaymentInclude });
        return { ok: true, body: payResult(bp) };
    } catch (error) {
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            (error.code === "P2002" || error.code === "P2034")
        ) {
            // The same key arrived twice at once: the other request won, return its result.
            const again = await findByKey(key);
            if (again) return replay(again, customerId);
            // Otherwise a unique clash on an invoice, or a concurrent change (serialization failure).
            return { ok: false, status: 409, code: "conflict", message: "bills changed while paying; fetch bills and try again" };
        }
        throw error;
    }
}

/** Receipt text from the web app's "receipt" template, for a bot payment. */
export async function receiptFor(paymentId: number): Promise<BotResult<{ payment_id: string; text: string; phone: string | null }>> {
    const bp = await prisma.botPayment.findUnique({ where: { id: paymentId }, include: botPaymentInclude });
    if (!bp) return { ok: false, status: 404, code: "not_found", message: "payment not found" };

    const tpl = await prisma.reminderTemplate.findUnique({ where: { type: "receipt" } });
    if (!tpl || !tpl.templateContent.trim()) {
        return { ok: false, status: 422, code: "receipt_template_missing", message: "set the receipt template on the Reminders page" };
    }

    const text = renderReceipt(tpl.templateContent, sortedInvoices(bp), {
        name: bp.customer.name,
        planName: bp.customer.plan.name,
    });
    return { ok: true, body: { payment_id: String(bp.id), text, phone: normalizePhone(bp.customer.whatsapp) } };
}
