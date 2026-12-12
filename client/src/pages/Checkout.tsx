import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Address, RazorpayOptions, RazorpaySuccessResponse } from "../types";
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, CreditCardIcon, MapPinIcon } from "lucide-react";
import { useCart } from "../context/CartContext";
import CheckoutAddress from "../components/Checkout/CheckoutAddress";
import CheckoutPayment from "../components/Checkout/CheckoutPayment";
import CheckoutReview from "../components/Checkout/CheckoutReview";
import api from "../config/api";
import toast from "react-hot-toast";
import { useAuth } from "../context/authContext";

const Checkout = () => {

    const navigate = useNavigate()
    const currency = import.meta.env.VITE_CURRENCY_SYMBOL || '$';

    const {items, cartTotal, clearCart} = useCart()
    const {user} = useAuth()

    const [step, setStep] = useState("address")
    const [loading, setLoading] = useState(false)

    const [address, setAddress] = useState<Address>({
        id: "",
        label: "Home",
        address: "",
        city: "",
        state: "",
        zip: "",
        isDefault: false,
        lat: 0,
        lng: 0,
    })

    const [paymentMethod, setPaymentMethod] = useState('card')
    const deliveryFee = cartTotal > 20 ? 0 : 1.99;
    const tax = cartTotal * 0.08;
    const total = cartTotal + deliveryFee + tax;

    const steps: {key: string; label: string; icon: typeof MapPinIcon}[] = [
        {key: "address", label: "Address", icon: MapPinIcon},
        {key: "payment", label: "Payment", icon: CreditCardIcon},
        {key: "review", label: "Review", icon: CheckIcon},
    ]

    const loadRazorpayScript = (): Promise<boolean> => {
        if (window.Razorpay) {
            return Promise.resolve(true);
        }

        return new Promise((resolve) => {
            const existingScript = document.querySelector<HTMLScriptElement>(
                'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
            );
            if (existingScript) {
                existingScript.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
                existingScript.addEventListener("error", () => resolve(false), { once: true });
                return;
            }

            const script = document.createElement("script");
            script.src = "https://checkout.razorpay.com/v1/checkout.js";
            script.async = true;
            script.onload = () => resolve(Boolean(window.Razorpay));
            script.onerror = () => resolve(false);
            document.body.appendChild(script);
        });
    };

    const recordPaymentFailure = async (orderId: string, razorpayOrderId: string, reason: string) => {
        try {
            await api.post(`/orders/${orderId}/payment-failed`, {
                reason,
                razorpay_order_id: razorpayOrderId,
            });
        } catch {
            // Best-effort status logging; do not mask user-facing payment feedback
        }
    };

    const handlePlaceOrder = async () => {
        setLoading(true);
        try {
            const orderData = {
                items: items.map((item) => ({
                    product: item.product.id,
                    quantity: item.quantity,
                })),
                shippingAddress: address,
                paymentMethod,
            };

            const { data } = await api.post('/orders', orderData);

            // Online payment flow via Razorpay Checkout
            if (paymentMethod === "card" || data.razorpayOrderId) {
                if (!data.razorpayOrderId || !data.key || !data.amount || !data.currency || !data.order?.id) {
                    toast.error("Invalid payment initialization response from server.");
                    setLoading(false);
                    return;
                }

                const scriptLoaded = await loadRazorpayScript();
                if (!scriptLoaded || !window.Razorpay) {
                    await recordPaymentFailure(
                        data.order.id,
                        data.razorpayOrderId,
                        "Razorpay Checkout script failed to load"
                    );
                    toast.error("Unable to load Razorpay Checkout. Please check your connection and try again.");
                    setLoading(false);
                    return;
                }

                let paymentFailedNotified = false;

                const options: RazorpayOptions = {
                    key: data.key,
                    amount: data.amount,
                    currency: data.currency,
                    name: "Instacart",
                    description: `Order #${data.order.id.slice(-8).toUpperCase()}`,
                    order_id: data.razorpayOrderId,
                    prefill: {
                        name: user?.name || "",
                        email: user?.email || "",
                        contact: user?.phone || "",
                    },
                    theme: {
                        color: "#1B3022",
                    },
                    modal: {
                        ondismiss: async () => {
                            if (!paymentFailedNotified) {
                                await recordPaymentFailure(
                                    data.order.id,
                                    data.razorpayOrderId,
                                    "Payment cancelled by customer"
                                );
                                toast.error("Payment cancelled. Your order was not placed.");
                            }
                            setLoading(false);
                        },
                    },
                    handler: async (response: RazorpaySuccessResponse) => {
                        try {
                            const verifyRes = await api.post("/orders/verify", {
                                orderId: data.order.id,
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_signature: response.razorpay_signature,
                            });

                            clearCart();
                            toast.success("Payment successful! Order placed.");
                            navigate(`/orders/${verifyRes.data.order.id}`);
                        } catch (verifyError: any) {
                            toast.error(
                                verifyError.response?.data?.message ||
                                "Payment verification failed. Please contact support."
                            );
                        } finally {
                            setLoading(false);
                            window.scrollTo(0, 0);
                        }
                    },
                };

                const razorpayInstance = new window.Razorpay(options);
                razorpayInstance.on("payment.failed", async (response) => {
                    paymentFailedNotified = true;
                    const reason =
                        response?.error?.description ||
                        response?.error?.reason ||
                        "Payment failed";
                    await recordPaymentFailure(data.order.id, data.razorpayOrderId, reason);
                    toast.error(`Payment failed: ${reason}`);
                    setLoading(false);
                });

                razorpayInstance.open();
                return;
            }

            // Cash on Delivery flow
            clearCart();
            toast.success("Order placed successfully");
            navigate(`/orders/${data.order.id}`);
            setLoading(false);
            window.scrollTo(0, 0);
        } catch (error: any) {
            toast.error(error.response?.data?.message || error.message);
            setLoading(false);
            window.scrollTo(0, 0);
        }
    };

    //Populate address from user's default address
    useState(() => {
        if(user?.addresses?.length) {
            const defaultAddr = user.addresses.find((a) => a.isDefault) || user.addresses[0]
            setAddress({
                id: defaultAddr?.id,
                label: defaultAddr?.label,
                address: defaultAddr?.address,
                city: defaultAddr?.city,
                state: defaultAddr?.state,
                zip: defaultAddr?.zip,
                isDefault: defaultAddr?.isDefault,
                lat: defaultAddr?.lat,
                lng: defaultAddr?.lng,
            })
        }
    })

    if(items.length === 0) {
        return (
            <div className="min-h-screen bg-app-cream flex-center">
                <div className="text-center">
                    <h2 className="text-xl font-semibold text-app-green mb-2"> Your cart is empty </h2>
                    <p className="text-sm text-app-text-light mb-4"> Add some products to checkout </p>
                    <button onClick={() => navigate('/products')} className="px-5 py-2.5 bg-app-green text-white text-sm font-medium rounded-xl hover:bg-appgreen-light transition-colors">
                        Browse Products
                    </button>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-app-cream">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                {/* Back Button */}
                <button className="flex items-center gap-2 text-sm text-app-text-light hover:text-app-green mb-6 transition-colors"
                        onClick={() => navigate(-1)}>
                    <ArrowLeftIcon className="size-4" /> Back
                </button>
                <h1 className="text-2xl font-semibold text-app-green mb-8"> Checkout </h1>

                {/* Steps */}
                <div className="flex items-center gap-2 mb-8">
                    {steps.map((s, i) => (
                        <div key={s.key} className="flex items-center gap-2">
                            <button className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${step === s.key ? "bg-app-green text-white" : "bg-white text-app-text-light"}`}
                                    onClick={() => setStep(s.key)}>
                                <s.icon className="size-4"/> {s.label}
                                {i < steps.length - 1 && <ChevronRightIcon className="size-4 text-app-text-light"/>}
                            </button>
                        </div>
                    ))}
                </div>

                <div className="grid md:grid-cols-3 gap-6">
                    {/* Main Form */}
                    <div className="md:col-span-2">
                        {step === "address" && <CheckoutAddress address={address} setAddress={setAddress} setStep={setStep} user={user}/>}
                        {step === "payment" && <CheckoutPayment paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} setStep={setStep}/>}
                        {step === "review" && <CheckoutReview address={address} items={items} handlePlaceOrder={handlePlaceOrder} loading={loading} total={total} paymentMethod={paymentMethod}/>}
                    </div>

                    {/* Order Summary Sidebar */}
                    <div className="bg-white rounded-2xl p-5 h-fit sticky top-24">
                        <h3 className="text-sm font-semibold text-app-green mb-4"> Order Summary </h3>
                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-app-text-light"> Subtotal ({items.length} items) </span>
                                <span> {currency}{cartTotal.toFixed(2)} </span>
                            </div>

                            <div className="flex justify-between">
                                <span className="text-app-text-light"> Delivery </span>
                                <span> 
                                    {deliveryFee === 0 ? <span className="text-app-success"> Free </span> : `${currency}${deliveryFee.toFixed(2)}`} 
                                </span>
                            </div>

                            <div className="flex justify-between">
                                <span className="text-app-text-light"> Tax </span>
                                <span> {currency}{tax.toFixed(2)} </span>
                            </div>

                            <div className="flex justify-between pt-3 border-t border-app-border text-base font-semibold">
                                <span> Total </span>
                                <span className="text-app-green"> {currency}{total.toFixed(2)} </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default Checkout;