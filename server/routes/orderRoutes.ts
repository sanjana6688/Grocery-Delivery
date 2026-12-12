import express from "express"
import auth from "../middleware/auth.js"
import { createOrder, getAllOrders, getOrder, getOrderLocation, getUserOrders, markPaymentFailed, updateOrderStatus, verifyRazorpayPayment } from "../controllers/orderController.js"
import admin from "../middleware/admin.js"

const orderRouter = express.Router()

orderRouter.post("/", auth, createOrder)
orderRouter.post("/verify", auth, verifyRazorpayPayment)
orderRouter.get("/", auth, getUserOrders)
orderRouter.get("/all", auth, admin, getAllOrders)
orderRouter.get("/:id", auth, getOrder)
orderRouter.post("/:id/payment-failed", auth, markPaymentFailed)
orderRouter.put("/:id/status", auth, updateOrderStatus)
orderRouter.get("/:id/location", auth, getOrderLocation)

export default orderRouter