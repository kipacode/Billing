import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { markInvoicesPaid } from "@/lib/billing";

export async function POST(request: Request) {
    try {
        const { invoiceIds, paidDate, method } = await request.json();

        if (!invoiceIds || !Array.isArray(invoiceIds) || invoiceIds.length === 0) {
            return NextResponse.json({ error: "Missing invoice IDs" }, { status: 400 });
        }

        const date = new Date(paidDate);

        // Perform updates in a transaction to ensure data integrity
        await prisma.$transaction(async (tx) => {
            await markInvoicesPaid(tx, invoiceIds, date, method);
        });

        return NextResponse.json({ success: true, count: invoiceIds.length });
    } catch (error) {
        console.error("Error in bulk payment:", error);
        return NextResponse.json(
            { error: "Internal Server Error" },
            { status: 500 }
        );
    }
}
