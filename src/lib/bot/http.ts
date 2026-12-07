import { timingSafeEqual } from "node:crypto";

/**
 * Helpers for the /api/bot routes used by the Telegram cashflow bot.
 * Spec: docs/anfielnet-api.md in kipacode/Cashflow-Assistant.
 */

export function botError(status: number, code: string, message: string): Response {
    return Response.json({ error: { code, message } }, { status });
}

/** Returns a 401 response unless the request carries `Authorization: Bearer <BOT_API_KEY>`. */
export function requireBotKey(req: Request): Response | null {
    const expected = process.env.BOT_API_KEY;
    const got = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (
        !expected ||
        got.length !== expected.length ||
        !timingSafeEqual(Buffer.from(got), Buffer.from(expected))
    ) {
        return botError(401, "unauthorized", "bad bot key");
    }
    return null;
}

/** Wraps a route handler with the bot key check and a JSON 500 on unexpected errors. */
export function botRoute<C>(handler: (req: Request, ctx: C) => Promise<Response>) {
    return async (req: Request, ctx: C): Promise<Response> => {
        const denied = requireBotKey(req);
        if (denied) return denied;
        try {
            return await handler(req, ctx);
        } catch (error) {
            console.error(`[bot api] ${req.method} ${new URL(req.url).pathname} failed:`, error);
            return botError(500, "internal_error", "Internal Server Error");
        }
    };
}

/** Parses a positive integer id from a route param, or null. */
export function parseId(raw: string): number | null {
    return /^\d+$/.test(raw) ? parseInt(raw, 10) : null;
}
