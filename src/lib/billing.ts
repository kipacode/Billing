import type { Prisma } from "@prisma/client";

/**
 * Billing rules shared by the web app routes and the Telegram bot routes,
 * so both create invoices and record payments the same way.
 */

/** Invoice number for a customer and month, e.g. INV-2026-12-007. */
export function invoiceNumberFor(customerId: number, month: number, year: number): string {
    const billingMonthStr = month.toString().padStart(2, "0");
    return `INV-${year}-${billingMonthStr}-${customerId.toString().padStart(3, "0")}`;
}

/** Data for a new unpaid invoice, priced from the customer's current plan and discount. */
export function newInvoiceData(
    customer: { id: number; discount: number; plan: { price: number } },
    month: number,
    year: number
): Prisma.InvoiceUncheckedCreateInput {
    const amount = customer.plan.price;
    const discount = customer.discount;
    return {
        customerId: customer.id,
        invoiceNumber: invoiceNumberFor(customer.id, month, year),
        billingMonth: month,
        billingYear: year,
        amount,
        discount,
        total: amount - discount,
        status: "unpaid",
        dueDate: new Date(year, month - 1, 20), // 20th of the month
    };
}

/**
 * Marks invoices paid and creates (or updates) their payment rows.
 * Must run inside a transaction. `botPaymentId` is set only by the bot routes.
 */
export async function markInvoicesPaid(
    tx: Prisma.TransactionClient,
    invoiceIds: number[],
    date: Date,
    method: string | undefined,
    botPaymentId?: number
) {
    for (const id of invoiceIds) {
        // 1. Update Invoice
        const invoice = await tx.invoice.update({
            where: { id },
            data: {
                status: "paid",
                paidDate: date,
            },
        });

        // 2. Create/Update Payment
        await tx.payment.upsert({
            where: { invoiceId: id },
            update: {
                paidAt: date,
                amount: invoice.total,
                method: method || "cash",
                ...(botPaymentId !== undefined ? { botPaymentId } : {}),
            },
            create: {
                invoiceId: id,
                amount: invoice.total,
                paidAt: date,
                method: method || "cash",
                ...(botPaymentId !== undefined ? { botPaymentId } : {}),
            },
        });
    }
}
