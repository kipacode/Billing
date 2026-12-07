import { formatIDR } from "./formatCurrency";

/**
 * Fills the WhatsApp receipt template ("Template Struk" on the Reminders page).
 * Used by the Invoices page and by the Telegram bot route, so customers always
 * get the same receipt text. Placeholders: {{nama}}, {{total}}, {{bulan}}, {{paket}}, {{harga}}.
 */
export interface ReceiptInvoice {
    billingMonth: number;
    billingYear: number;
    amount: number;
    total: number;
}

export function renderReceipt(
    template: string,
    invoices: ReceiptInvoice[],
    customer: { name?: string | null; planName?: string | null }
): string {
    if (invoices.length === 0) return template;

    const first = invoices[0];

    // Sort by billing date
    const sorted = [...invoices].sort((a, b) => {
        if (a.billingYear !== b.billingYear) return a.billingYear - b.billingYear;
        return a.billingMonth - b.billingMonth;
    });

    const periods = sorted.map(inv => {
        const date = new Date(inv.billingYear, inv.billingMonth - 1);
        return date.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
    }).join(", ");

    const totalAmount = invoices.reduce((sum, inv) => sum + inv.total, 0);
    const planName = customer.planName || "Internet";
    const planPrice = formatIDR(first.amount);

    return template
        .replace(/{{nama}}/g, customer.name || "")
        .replace(/{{total}}/g, formatIDR(totalAmount))
        .replace(/{{bulan}}/g, periods)
        .replace(/{{paket}}/g, planName)
        .replace(/{{harga}}/g, planPrice);
}
