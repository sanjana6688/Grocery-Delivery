
import { Request, Response } from "express";
import crypto from "crypto";
import { prisma } from "../config/prisma.js";
import { finalizeOnlineOrderPayment } from "./orderController.js";

export const razorpayWebhook = async (
    req: Request,
    res: Response
) => {
    try {
        const signature = req.headers["x-razorpay-signature"] as string;

        const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

        if (!signature || !secret) {
            return res.status(400).json({
                message: "Missing webhook signature or secret"
            });
        }

        const rawBody = Buffer.isBuffer(req.body)
            ? req.body
            : Buffer.from(JSON.stringify(req.body));

        // Verify Razorpay webhook signature
        const expectedSignature = crypto
            .createHmac("sha256", secret)
            .update(rawBody)
            .digest("hex");

        const expectedBuffer = Buffer.from(expectedSignature, "hex");
        const receivedBuffer = Buffer.from(signature, "hex");

        if (
            expectedBuffer.length === 0 ||
            expectedBuffer.length !== receivedBuffer.length ||
            !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
        ) {
            return res.status(400).json({
                message: "Invalid webhook signature"
            });
        }

        // Parse webhook payload after signature verification
        const event = JSON.parse(rawBody.toString("utf8"));

        // Handle successful payment
        if (event.event === "payment.captured") {
            const payment = event.payload.payment.entity;

            const order = await prisma.order.findFirst({
                where: {
                    razorpayOrderId: payment.order_id
                }
            });

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            await finalizeOnlineOrderPayment(
                order.id,
                `Payment captured via Razorpay webhook (Payment ID: ${payment.id})`
            );
        }

        // Handle failed payment
        if (event.event === "payment.failed") {
            const payment = event.payload.payment.entity;

            const order = await prisma.order.findFirst({
                where: {
                    razorpayOrderId: payment.order_id
                }
            });

            if (order && !order.isPaid) {
                const history = (Array.isArray(order.statusHistory) ? order.statusHistory : []) as any[];
                history.push({
                    status: "Payment Failed",
                    note: payment.error_description || "Razorpay payment failed",
                    timestamp: new Date()
                });
                await prisma.order.update({
                    where: { id: order.id },
                    data: {
                        status: "Payment Failed",
                        statusHistory: history
                    }
                });
            }
        }

        return res.status(200).json({
            received: true
        });

    } catch (error) {
        console.error("Razorpay webhook error:", error);

        return res.status(500).json({
            message: "Webhook processing failed"
        });
    }
};
