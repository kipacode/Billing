import { botError, botRoute, parseId } from "@/lib/bot/http";
import { isDate } from "@/lib/bot/billing";
import { payMonths } from "@/lib/bot/payments";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/bot/customers/:id/pay
 * Body: { periods: ["2026-12", ...], amount, method: "cash"|"transfer", date: "YYYY-MM-DD", idempotency_key }
 */
export const POST = botRoute(async (req: Request, { params }: Ctx) => {
    const id = parseId((await params).id);
    if (id === null) return botError(404, "not_found", "customer not found");

    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return botError(400, "invalid_request", "body must be JSON");
    }
    if (!body || typeof body !== "object") return botError(400, "invalid_request", "body must be a JSON object");

    if (body.method !== "cash" && body.method !== "transfer") {
        return botError(400, "invalid_request", "method must be cash or transfer");
    }
    if (!isDate(body.date)) return botError(400, "invalid_request", "date must be YYYY-MM-DD");
    const key = body.idempotency_key;
    if (typeof key !== "string" || key.length === 0 || key.length > 200) {
        return botError(400, "invalid_request", "idempotency_key is required");
    }

    const result = await payMonths(id, {
        periods: body.periods,
        amount: body.amount,
        method: body.method,
        date: body.date,
        idempotency_key: key,
    });
    return result.ok ? Response.json(result.body) : botError(result.status, result.code, result.message);
});
