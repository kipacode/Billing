/**
 * Pure helpers for the Telegram bot routes: periods, customer shape and
 * payment validation. No database access here, so it is easy to test.
 */

export type Period = string; // YYYY-MM

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function isPeriod(s: unknown): s is Period {
    return typeof s === "string" && PERIOD_RE.test(s);
}

export function toPeriod(month: number, year: number): Period {
    return `${year}-${month.toString().padStart(2, "0")}`;
}

export function parsePeriod(p: Period): { month: number; year: number } {
    const [y, m] = p.split("-").map(Number);
    return { month: m, year: y };
}

export function addMonths(p: Period, n: number): Period {
    const { month, year } = parsePeriod(p);
    const idx = year * 12 + (month - 1) + n;
    return toPeriod((idx % 12) + 1, Math.floor(idx / 12));
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isDate(s: unknown): s is string {
    if (typeof s !== "string" || !DATE_RE.test(s)) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Current month in WIB (UTC+7). */
export function currentWibPeriod(now = new Date()): Period {
    const wib = new Date(now.getTime() + WIB_OFFSET_MS);
    return toPeriod(wib.getUTCMonth() + 1, wib.getUTCFullYear());
}

/** ISO timestamp in WIB, e.g. 2026-12-07T07:00:00+07:00. */
export function toWibIso(d: Date): string {
    const wib = new Date(d.getTime() + WIB_OFFSET_MS);
    return wib.toISOString().replace(/\.\d{3}Z$/, "+07:00");
}

/** wa.me-ready number (62…, digits only), or null. */
export function normalizePhone(raw: string | null | undefined): string | null {
    const digits = (raw ?? "").replace(/\D/g, "");
    if (!digits) return null;
    if (digits.startsWith("62")) return digits;
    if (digits.startsWith("0")) return `62${digits.slice(1)}`;
    if (digits.startsWith("8")) return `62${digits}`;
    return digits;
}

export interface CustomerWithPlan {
    id: number;
    name: string;
    area: number;
    whatsapp: string;
    discount: number;
    plan: { name: string; price: number };
}

/** What the customer is billed each month (plan price minus discount). */
export function monthlyFee(c: Pick<CustomerWithPlan, "discount" | "plan">): number {
    return c.plan.price - c.discount;
}

export function toBotCustomer(c: CustomerWithPlan) {
    return {
        id: String(c.id),
        name: c.name,
        area: `Area ${c.area}`,
        package_name: c.plan.name,
        monthly_fee: monthlyFee(c),
        phone: normalizePhone(c.whatsapp),
    };
}

export interface InvoiceLite {
    id: number;
    billingMonth: number;
    billingYear: number;
    status: string; // "paid" | "unpaid" | "overdue"
    total: number;
}

export function invoicePeriod(inv: Pick<InvoiceLite, "billingMonth" | "billingYear">): Period {
    return toPeriod(inv.billingMonth, inv.billingYear);
}

/** Unpaid (incl. overdue) invoices oldest first, and the latest paid one. */
export function splitInvoices<T extends InvoiceLite>(invoices: T[]) {
    const sorted = [...invoices].sort((a, b) => invoicePeriod(a).localeCompare(invoicePeriod(b)));
    const unpaid = sorted.filter(i => i.status !== "paid");
    const paid = sorted.filter(i => i.status === "paid");
    return { unpaid, lastPaid: paid.length ? paid[paid.length - 1] : null };
}

export const MAX_PERIODS = 24;

export type PaymentPlan =
    | { ok: true; payInvoiceIds: number[]; createPeriods: Period[]; total: number }
    | { ok: false; status: number; code: string; message: string };

/**
 * Checks a bot payment request against the customer's invoices.
 * - periods must start at the oldest unpaid month (or the month after the last
 *   paid one, or the current month for a customer with no invoices) and be consecutive;
 * - months without an invoice are created (paying ahead);
 * - amount must equal the sum of the months' bills (no partial payments).
 */
export function planPayment(args: {
    invoices: InvoiceLite[];
    fee: number;
    periods: unknown;
    amount: unknown;
    currentPeriod: Period;
}): PaymentPlan {
    const { invoices, fee, periods, amount, currentPeriod } = args;
    const bad = (status: number, code: string, message: string): PaymentPlan => ({ ok: false, status, code, message });

    if (!Array.isArray(periods) || periods.length === 0 || !periods.every(isPeriod)) {
        return bad(400, "invalid_request", "periods must be a non-empty list of YYYY-MM");
    }
    if (periods.length > MAX_PERIODS) {
        return bad(400, "invalid_request", `at most ${MAX_PERIODS} months per payment`);
    }
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        return bad(400, "invalid_request", "amount must be a positive number");
    }

    const { unpaid, lastPaid } = splitInvoices(invoices);
    const expectedStart = unpaid.length
        ? invoicePeriod(unpaid[0])
        : lastPaid
            ? addMonths(invoicePeriod(lastPaid), 1)
            : currentPeriod;

    if (periods[0] !== expectedStart) {
        return bad(409, "period_mismatch", `payment must start at ${expectedStart}`);
    }
    for (let i = 1; i < periods.length; i++) {
        if (periods[i] !== addMonths(periods[i - 1], 1)) {
            return bad(409, "period_mismatch", "periods must be consecutive months");
        }
    }

    const byPeriod = new Map(invoices.map(inv => [invoicePeriod(inv), inv]));
    const payInvoiceIds: number[] = [];
    const createPeriods: Period[] = [];
    let total = 0;
    for (const p of periods) {
        const inv = byPeriod.get(p);
        if (inv && inv.status === "paid") {
            return bad(409, "period_mismatch", `${p} is already paid`);
        }
        if (inv) {
            payInvoiceIds.push(inv.id);
            total += inv.total;
        } else {
            createPeriods.push(p);
            total += fee;
        }
    }

    if (Math.round(amount) !== Math.round(total)) {
        return bad(422, "amount_mismatch", `amount must be ${Math.round(total)} for ${periods.length} month(s)`);
    }
    return { ok: true, payInvoiceIds, createPeriods, total };
}
