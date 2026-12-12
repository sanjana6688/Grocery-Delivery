import { Request, Response } from "express";
import crypto from "crypto";
import { prisma } from "../config/prisma.js";
import { inngest } from "../inngest/index.js";
import { razorpay } from "../config/razorpay.js";

/**
 * Atomically marks an unpaid online order as paid, transitions status to "Placed",
 * decrements product stock once, and dispatches Inngest events.
 */
export const finalizeOnlineOrderPayment = async (
    orderId: string,
    paymentNote: string
) => {
    const result = await prisma.$transaction(async (tx) => {
        const existingOrder = await tx.order.findUnique({
            where: { id: orderId }
        });

        if (!existingOrder) {
            return { found: false, finalized: false, order: null };
        }

        if (existingOrder.isPaid) {
            return { found: true, finalized: false, order: existingOrder };
        }

        const history = (Array.isArray(existingOrder.statusHistory)
            ? existingOrder.statusHistory
            : []) as any[];

        history.push({
            status: "Placed",
            note: paymentNote,
            timestamp: new Date()
        });

        // Atomic guard ensures duplicate callbacks/webhooks cannot finalize twice
        const claimed = await tx.order.updateMany({
            where: {
                id: orderId,
                isPaid: false
            },
            data: {
                isPaid: true,
                status: "Placed",
                statusHistory: history
            }
        });

        if (claimed.count === 0) {
            const latestOrder = await tx.order.findUnique({
                where: { id: orderId }
            });
            return { found: true, finalized: false, order: latestOrder };
        }

        const orderItems = (Array.isArray(existingOrder.items) ? existingOrder.items : []) as any[];
        for (const item of orderItems) {
            await tx.product.update({
                where: { id: item.product },
                data: {
                    stock: { decrement: item.quantity }
                }
            });
        }

        const updatedOrder = await tx.order.findUnique({
            where: { id: orderId }
        });

        return { found: true, finalized: true, order: updatedOrder };
    });

    if (result.finalized && result.order) {
        const orderItems = (Array.isArray(result.order.items) ? result.order.items : []) as any[];
        try {
            for (const item of orderItems) {
                await inngest.send({
                    name: "inventory/stock.updated",
                    data: { productId: item.product }
                });
            }

            await inngest.send({
                name: "order/placed",
                data: { orderId: result.order.id }
            });
        } catch (inngestError) {
            console.error("Failed to dispatch Inngest events:", inngestError);
        }
    }

    return result;
};

// Create Order
// POST /api/orders
export const createOrder = async (req: Request, res: Response) => {
    const { items, shippingAddress, paymentMethod } = req.body;

    // Check if order items are empty or invalid
    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: "No order items" });
    }

    // Validate payment method
    if (!["card", "cash"].includes(paymentMethod)) {
        return res.status(400).json({ message: "Invalid payment method" });
    }

    if (paymentMethod === "card" && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)) {
        return res.status(500).json({ message: "Razorpay is not configured on the server" });
    }

    // Validate quantities
    if (items.some((item: any) =>
        !Number.isInteger(item.quantity) || item.quantity <= 0
    )) {
        return res.status(400).json({ message: "Invalid product quantity" });
    }

    // Look up actual prices from the database
    const productIds = items.map((i: any) => i.product);

    const products = await prisma.product.findMany({
        where: { id: { in: productIds } }
    });

    const productMap: Record<string, (typeof products)[0]> = {};

    products.forEach((p) => {
        productMap[p.id] = p;
    });

    // Check if products exist and are in stock
    for (const item of items) {
        const product = productMap[item.product];

        if (!product || (product.stock ?? 0) < item.quantity) {
            return res.status(400).json({
                message: "Product out of stock"
            });
        }
    }

    // Prepare order items using actual database prices
    const orderItems = items.map((item: any) => {
        const dbProduct = productMap[item.product];

        return {
            product: dbProduct.id,
            name: dbProduct.name,
            image: dbProduct.image,
            price: dbProduct.price,
            quantity: item.quantity,
            unit: dbProduct.unit
        };
    });

    // Calculate subtotal, delivery fee, tax and total
    const subtotal = orderItems.reduce(
        (sum: number, item: any) =>
            sum + item.price * item.quantity, 0
    );

    const deliveryFee = subtotal > 20 ? 0 : 1.99;

    const tax = Math.round(subtotal * 0.08 * 100) / 100;

    const total = Math.round(
        (subtotal + deliveryFee + tax) * 100
    ) / 100;

    const isOnlinePayment = paymentMethod === "card";
    const initialStatus = isOnlinePayment ? "Payment Pending" : "Placed";
    const initialNote = isOnlinePayment
        ? "Order created, awaiting Razorpay payment"
        : "Order placed successfully";

    // Create order in database
    const order = await prisma.order.create({
        data: {
            userId: req.user!.id,
            items: orderItems,
            shippingAddress,
            paymentMethod,
            subtotal,
            deliveryFee,
            tax,
            total,
            status: initialStatus,
            isPaid: false,
            statusHistory: [
                {
                    status: initialStatus,
                    note: initialNote,
                    timestamp: new Date()
                }
            ]
        }
    });

    // Razorpay payment integration
    if (isOnlinePayment) {
        const razorpayCurrency = process.env.RAZORPAY_CURRENCY || "INR";

        let razorpayOrder;
        try {
            razorpayOrder = await razorpay.orders.create({
                amount: Math.round(total * 100), // Smallest currency unit (paise for INR)
                currency: razorpayCurrency,
                receipt: order.id,
                notes: {
                    orderId: order.id
                }
            });
        } catch (rzpError: any) {
            const history = (Array.isArray(order.statusHistory) ? order.statusHistory : []) as any[];
            history.push({
                status: "Payment Failed",
                note: rzpError?.error?.description || rzpError?.message || "Failed to initialize Razorpay order",
                timestamp: new Date()
            });
            await prisma.order.update({
                where: { id: order.id },
                data: {
                    status: "Payment Failed",
                    statusHistory: history
                }
            });
            return res.status(502).json({
                message: rzpError?.error?.description || "Unable to initiate Razorpay payment. Please try again."
            });
        }

        // Save Razorpay order ID in database
        const updatedOrder = await prisma.order.update({
            where: { id: order.id },
            data: {
                razorpayOrderId: razorpayOrder.id
            }
        });

        // Return Razorpay details to frontend
        return res.json({
            order: updatedOrder,
            razorpayOrderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            key: process.env.RAZORPAY_KEY_ID
        });
    }

    // Cash payment: decrease stock
    for (const item of orderItems) {
        await prisma.product.update({
            where: { id: item.product },
            data: {
                stock: { decrement: item.quantity }
            }
        });
    }

    // Send stock update events
    for (const item of orderItems) {
        await inngest.send({
            name: "inventory/stock.updated",
            data: { productId: item.product }
        });
    }

    // Send order placed event
    await inngest.send({
        name: "order/placed",
        data: { orderId: order.id }
    });

    // Return order details after processing
    return res.json({ order });
};

// Verify Razorpay Payment
// POST /api/orders/verify
export const verifyRazorpayPayment = async (req: Request, res: Response) => {
    try {
        const {
            orderId,
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature
        } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ message: "Missing Razorpay payment verification details" });
        }

        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keySecret) {
            return res.status(500).json({ message: "Razorpay secret is not configured" });
        }

        const order = await prisma.order.findFirst({
            where: {
                userId: req.user!.id,
                razorpayOrderId: razorpay_order_id,
                ...(orderId ? { id: orderId } : {})
            }
        });

        if (!order) {
            return res.status(404).json({ message: "Order not found" });
        }

        // Verify signature using HMAC SHA256
        const expectedSignature = crypto
            .createHmac("sha256", keySecret)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        const expectedBuffer = Buffer.from(expectedSignature, "hex");
        const receivedBuffer = Buffer.from(String(razorpay_signature), "hex");

        const isValidSignature =
            expectedBuffer.length > 0 &&
            expectedBuffer.length === receivedBuffer.length &&
            crypto.timingSafeEqual(expectedBuffer, receivedBuffer);

        if (!isValidSignature) {
            if (!order.isPaid) {
                const history = (Array.isArray(order.statusHistory) ? order.statusHistory : []) as any[];
                history.push({
                    status: "Payment Failed",
                    note: "Payment signature verification failed",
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
            return res.status(400).json({ message: "Invalid payment signature" });
        }

        const result = await finalizeOnlineOrderPayment(
            order.id,
            `Payment verified successfully (Payment ID: ${razorpay_payment_id})`
        );

        return res.json({
            message: result.finalized
                ? "Payment verified and order placed successfully"
                : "Payment already verified",
            order: result.order
        });
    } catch (error: any) {
        console.error("Verify Razorpay payment error:", error);
        return res.status(500).json({ message: error.message || "Payment verification failed" });
    }
};

// Mark Razorpay payment as failed or cancelled
// POST /api/orders/:id/payment-failed
export const markPaymentFailed = async (req: Request, res: Response) => {
    try {
        const { reason, razorpay_order_id } = req.body || {};

        const order = await prisma.order.findFirst({
            where: {
                id: req.params.id as string,
                userId: req.user!.id,
                ...(razorpay_order_id ? { razorpayOrderId: razorpay_order_id } : {})
            }
        });

        if (!order) {
            return res.status(404).json({ message: "Order not found" });
        }

        if (order.paymentMethod !== "card") {
            return res.status(400).json({ message: "Invalid payment method for this action" });
        }

        // Never overwrite an already paid order
        if (order.isPaid) {
            return res.json({ message: "Order is already paid", order });
        }

        const history = (Array.isArray(order.statusHistory) ? order.statusHistory : []) as any[];
        history.push({
            status: "Payment Failed",
            note: reason || "Payment cancelled or failed",
            timestamp: new Date()
        });

        const updatedOrder = await prisma.order.update({
            where: { id: order.id },
            data: {
                status: "Payment Failed",
                statusHistory: history
            }
        });

        return res.json({
            message: "Payment failure recorded",
            order: updatedOrder
        });
    } catch (error: any) {
        console.error("Mark payment failed error:", error);
        return res.status(500).json({ message: error.message || "Failed to update payment status" });
    }
};

// Get User's Orders
// GET /api/orders
export const getUserOrders = async (req: Request, res: Response) => {
    const { status } = req.query

    const where: any = {
        userId: req.user!.id,
        NOT: [{paymentMethod: "card", isPaid: false}]
    }

    if(status && status !== "all") {
        where.status = status
    }

    const orders = await prisma.order.findMany({
        where,
        include: {deliveryPartner: {select: {name: true, phone: true}}},
        orderBy: { createdAt: "desc" }
    })

    res.json({orders})
}

// Get single order
// /api/orders/:id
export const getOrder = async (req: Request, res: Response) => {
    const order = await prisma.order.findFirst({
        where: {id: req.params.id as string, userId: req.user!.id},
        include: {deliveryPartner: {select: {name: true, phone: true, avatar: true, vehicleType: true}}}
    })

    if(!order) {
        return res.status(404).json({message: "Order not found"})
    }
    res.json({order})
}

// Update order status (admin)
// PUT /api/orders/:id/status
export const updateOrderStatus = async (req: Request, res: Response) => {
    const { status, note } = req.body
    const order = await prisma.order.findUnique({
        where: {id: req.params.id as string} 
    })

    if(!order) {
        return res.status(404).json({message: "Order not found"})
    }

    const history = (Array.isArray(order.statusHistory) ? order.statusHistory : []) as any[]
    history.push({status, note: note || `Order ${status.toLowerCase()}`, timestamp: new Date()})
    
    const updatedOrder = await prisma.order.update({
        where: {id: req.params.id as string},
        data: {status, statusHistory: history}
    })

    res.json({order: updatedOrder})
}

// Get all orders (admin)
// GET /api/orders/all
export const getAllOrders = async (req: Request, res: Response) => {
    const orders = await prisma.order.findMany({
        where: {NOT: [{paymentMethod: "card", isPaid: false}]},
        include: {
            user: {select: {name: true, email: true}},
            deliveryPartner: {select: {name: true, email: true}} 
        },
        orderBy: {createdAt: "desc"}
    })

    res.json({orders})
}

// Get order loacation
// GET /api/orders/:id/location
export const getOrderLocation = async (req: Request, res: Response) => {
    const order = await prisma.order.findFirst({
        where: {id: req.params.id as string, userId: req.user!.id},
        select: {liveLocation: true, status: true}
    })

    if(!order) return res.status(404).json({message: "Order not found"})
    res.json({liveLocation: order.liveLocation, status: order.status})
}