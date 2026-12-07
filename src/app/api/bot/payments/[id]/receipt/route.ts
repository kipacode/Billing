import { botError, botRoute, parseId } from "@/lib/bot/http";
import { receiptFor } from "@/lib/bot/payments";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/bot/payments/:id/receipt — WhatsApp receipt text from the web app's template. */
export const GET = botRoute(async (_req: Request, { params }: Ctx) => {
    const id = parseId((await params).id);
    if (id === null) return botError(404, "not_found", "payment not found");

    const result = await receiptFor(id);
    return result.ok ? Response.json(result.body) : botError(result.status, result.code, result.message);
});
