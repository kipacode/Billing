import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { botError, botRoute } from "@/lib/bot/http";
import { toBotCustomer } from "@/lib/bot/billing";

export const dynamic = "force-dynamic";

/**
 * GET /api/bot/customers/search?q=budi%20area%203
 * Every word must match the name, address, area number or customer id. Max 10, active first.
 */
export const GET = botRoute(async (req: Request) => {
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    // "area" on its own is noise ("budi area 3"); the number after it matches the area.
    const words = q.split(/\s+/).filter(w => w && w.toLowerCase() !== "area").slice(0, 8);
    if (words.length === 0) {
        return botError(400, "invalid_request", "q is required");
    }

    const where: Prisma.CustomerWhereInput = {
        AND: words.map(word => {
            const or: Prisma.CustomerWhereInput[] = [
                { name: { contains: word, mode: "insensitive" } },
                { address: { contains: word, mode: "insensitive" } },
            ];
            if (/^\d{1,9}$/.test(word)) {
                const n = parseInt(word, 10);
                or.push({ id: n }, { area: n });
            }
            return { OR: or };
        }),
    };

    const customers = await prisma.customer.findMany({
        where,
        include: { plan: true },
        // "active" sorts before "suspended"
        orderBy: [{ status: "asc" }, { name: "asc" }],
        take: 10,
    });

    return Response.json({ customers: customers.map(toBotCustomer) });
});
