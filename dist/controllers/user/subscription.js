"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.confirmSubscriptionPayment = exports.upgradeSubscription = exports.renewSubscription = exports.getSubscriptionStats = exports.getUserSubscriptions = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const Subscription_1 = __importDefault(require("../../models/Subscription"));
const subscriptionAccess_1 = require("../../utils/subscriptionAccess");
const Payment_1 = __importDefault(require("../../models/Payment"));
const User_1 = __importDefault(require("../../models/User"));
const stripeService_1 = require("../../utils/stripeService");
const emailService_1 = require("../../utils/emailService");
// Get user's subscriptions
exports.getUserSubscriptions = (0, express_async_handler_1.default)(async (req, res) => {
    var _a;
    try {
        const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a._id;
        const { includeAll } = req.query; // Query parameter to get all subscriptions (for payment history)
        if (!userId) {
            res.status(401).json({
                message: 'Authentication required',
                error: 'User not authenticated'
            });
            return;
        }
        // Build query - if includeAll is true, get all subscriptions; otherwise only active ones.
        // Status is the source of truth for access/state. Do not hard-filter by endDate here,
        // because Stripe/webhook timing can temporarily leave endDate stale.
        const query = { userId };
        if (includeAll !== 'true') {
            query.status = 'active';
        }
        // Get subscriptions based on query
        const subscriptions = await Subscription_1.default.find(query)
            .populate('qrCodeId', 'code imageUrl')
            .sort({ createdAt: -1 })
            .lean();
        // Calculate days remaining for each subscription
        const subscriptionsWithDaysRemaining = subscriptions.map(subscription => {
            const now = new Date();
            const endDate = new Date(subscription.endDate);
            const timeDiff = endDate.getTime() - now.getTime();
            const daysRemaining = Math.ceil(timeDiff / (1000 * 3600 * 24));
            return {
                ...subscription,
                daysRemaining: Math.max(0, daysRemaining),
                isExpiringSoon: daysRemaining <= 7 && daysRemaining > 0,
                isExpired: daysRemaining <= 0
            };
        });
        // Get the primary subscription (the most recent one)
        const primarySubscription = subscriptionsWithDaysRemaining[0] || null;
        const hasActiveSubscription = subscriptionsWithDaysRemaining.length > 0;
        let paymentFailureLapsed = null;
        if (!hasActiveSubscription) {
            const lapsed = await Subscription_1.default.findOne({
                userId,
                status: { $in: ['expired', 'cancelled'] },
            })
                .sort({ updatedAt: -1 })
                .lean();
            if (lapsed) {
                paymentFailureLapsed = {
                    _id: lapsed._id.toString(),
                    type: lapsed.type,
                    endDate: lapsed.endDate,
                    stripeSubscriptionId: lapsed.stripeSubscriptionId,
                    endedDueToPaymentFailure: !!lapsed.endedDueToPaymentFailure,
                    status: lapsed.status,
                };
            }
        }
        const paymentHistory = await Payment_1.default.find({
            userId,
            paymentType: 'subscription',
        })
            .sort({ createdAt: -1 })
            .lean();
        res.status(200).json({
            message: 'User subscriptions retrieved successfully',
            status: 200,
            subscriptions: subscriptionsWithDaysRemaining,
            primarySubscription,
            hasActiveSubscription,
            paymentFailureLapsed,
            paymentHistory,
        });
    }
    catch (error) {
        console.error('Error getting user subscriptions:', error);
        res.status(500).json({
            message: 'Failed to get user subscriptions',
            error: 'Internal server error'
        });
    }
});
// Get subscription statistics
exports.getSubscriptionStats = (0, express_async_handler_1.default)(async (req, res) => {
    var _a;
    try {
        const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a._id;
        if (!userId) {
            res.status(401).json({
                message: 'Authentication required',
                error: 'User not authenticated'
            });
            return;
        }
        const now = new Date();
        // Get subscription counts
        const [activeSubscriptions, expiredSubscriptions, totalSubscriptions] = await Promise.all([
            Subscription_1.default.countDocuments({
                userId,
                status: 'active'
            }),
            Subscription_1.default.countDocuments({
                userId,
                status: { $in: ['expired', 'cancelled'] }
            }),
            Subscription_1.default.countDocuments({ userId })
        ]);
        // Get total amount spent
        const totalSpentResult = await Subscription_1.default.aggregate([
            { $match: { userId: userId } },
            { $group: { _id: null, totalSpent: { $sum: '$amountPaid' } } }
        ]);
        const totalSpent = totalSpentResult.length > 0 ? totalSpentResult[0].totalSpent : 0;
        res.status(200).json({
            message: 'Subscription statistics retrieved successfully',
            status: 200,
            stats: {
                activeSubscriptions,
                expiredSubscriptions,
                totalSubscriptions,
                totalSpent
            }
        });
    }
    catch (error) {
        console.error('Error getting subscription statistics:', error);
        res.status(500).json({
            message: 'Failed to get subscription statistics',
            error: 'Internal server error'
        });
    }
});
// Renew subscription
exports.renewSubscription = (0, express_async_handler_1.default)(async (req, res) => {
    var _a;
    try {
        const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a._id;
        const { subscriptionId } = req.body;
        if (!userId) {
            res.status(401).json({
                message: 'Authentication required',
                error: 'User not authenticated'
            });
            return;
        }
        if (!subscriptionId) {
            res.status(400).json({
                message: 'Subscription ID is required',
                error: 'Invalid request body'
            });
            return;
        }
        const subscription = await Subscription_1.default.findOne({
            _id: subscriptionId,
            userId,
        });
        if (!subscription) {
            res.status(404).json({
                message: 'Subscription not found',
                error: 'Subscription does not exist'
            });
            return;
        }
        const canRenew = subscription.status === 'active' ||
            subscription.status === 'expired' ||
            subscription.status === 'cancelled';
        if (!canRenew) {
            res.status(404).json({
                message: 'Active subscription not found',
                error: 'Subscription does not exist or is not active'
            });
            return;
        }
        // Check if it's a lifetime subscription
        if (subscription.type === 'lifetime') {
            res.status(400).json({
                message: 'Lifetime subscriptions do not need renewal',
                error: 'Invalid operation'
            });
            return;
        }
        // Use original subscription's currency and amount for renewal (maintain consistency)
        // If subscription doesn't have currency, fallback to default pricing
        let finalAmount;
        let finalCurrency;
        if (subscription.currency && subscription.amountPaid) {
            // Use the original subscription's currency and amount
            finalAmount = subscription.amountPaid;
            finalCurrency = subscription.currency.toLowerCase();
        }
        else {
            // Fallback to default pricing (backward compatibility)
            const defaultPricing = {
                monthly: 2.75,
                yearly: 28.99
            };
            finalAmount = defaultPricing[subscription.type];
            finalCurrency = 'gbp';
        }
        const amountInCents = Math.round(finalAmount * 100);
        // Create/reuse Stripe customer so renewal payment method can be saved for future auto-renew.
        const user = await User_1.default.findById(userId);
        let stripeCustomerId;
        if (user === null || user === void 0 ? void 0 : user.email) {
            const customerResult = await (0, stripeService_1.getOrCreateCustomer)(user.email, user.firstName || user.email, {
                userId: userId.toString(),
            });
            if (!('error' in customerResult)) {
                stripeCustomerId = customerResult.customerId;
            }
        }
        // Create Stripe payment intent
        const paymentResult = await (0, stripeService_1.createSubscriptionPaymentIntent)({
            amount: amountInCents,
            currency: finalCurrency,
            customerId: stripeCustomerId,
            setupFutureUsage: 'off_session',
            metadata: {
                userId: userId.toString(),
                subscriptionType: subscription.type,
                action: 'renewal',
                originalSubscriptionId: subscription._id.toString()
            }
        });
        if (!paymentResult.success) {
            res.status(500).json({
                message: 'Failed to create payment intent',
                error: paymentResult.error
            });
            return;
        }
        res.status(200).json({
            message: 'Renewal payment intent created successfully',
            status: 200,
            payment: {
                paymentIntentId: paymentResult.paymentIntentId,
                clientSecret: paymentResult.clientSecret,
                publishableKey: process.env.STRIPE_PUBLISH_KEY
            },
            subscription: {
                id: subscription._id,
                type: subscription.type,
                amount: finalAmount,
                currency: finalCurrency.toUpperCase()
            }
        });
    }
    catch (error) {
        console.error('Error creating renewal payment intent:', error);
        res.status(500).json({
            message: 'Failed to create renewal payment intent',
            error: 'Internal server error'
        });
    }
});
// Upgrade subscription
exports.upgradeSubscription = (0, express_async_handler_1.default)(async (req, res) => {
    var _a;
    try {
        const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a._id;
        const { subscriptionId, newType, amount, currency } = req.body;
        if (!userId) {
            res.status(401).json({
                message: 'Authentication required',
                error: 'User not authenticated'
            });
            return;
        }
        if (!subscriptionId || !newType) {
            res.status(400).json({
                message: 'Subscription ID and new type are required',
                error: 'Invalid request body'
            });
            return;
        }
        // Validate new type
        if (!['monthly', 'yearly', 'lifetime'].includes(newType)) {
            res.status(400).json({
                message: 'Invalid subscription type',
                error: 'Type must be monthly, yearly, or lifetime'
            });
            return;
        }
        // Find the subscription
        const subscription = await Subscription_1.default.findOne({
            _id: subscriptionId,
            userId,
            status: 'active'
        });
        if (!subscription) {
            res.status(404).json({
                message: 'Active subscription not found',
                error: 'Subscription does not exist or is not active'
            });
            return;
        }
        // A free (pay-what-you-can) subscriber starting to pay is not really an "upgrade"
        // between paid tiers, so neither check below applies to them. Free rows are stored
        // as type 'lifetime' purely so existing endDate checks keep working — they are not
        // a purchased lifetime plan, and the customer must be able to move to any plan.
        const isFreeSubscription = Boolean(subscription.isFree);
        if (!isFreeSubscription) {
            // Check if it's already the same type
            if (subscription.type === newType) {
                res.status(400).json({
                    message: 'Subscription is already of this type',
                    error: 'No upgrade needed'
                });
                return;
            }
            // Check if trying to downgrade from lifetime
            if (subscription.type === 'lifetime') {
                res.status(400).json({
                    message: 'Cannot downgrade from lifetime subscription',
                    error: 'Invalid operation'
                });
                return;
            }
        }
        // Use price from frontend (IP-based) or fallback to default pricing
        let finalAmount;
        let finalCurrency;
        if (amount && currency) {
            // Validate amount is reasonable (prevent manipulation)
            // Same floor as the pay-what-you-can flow: paying nothing is its own path.
            const minAmount = (0, subscriptionAccess_1.minimumCustomAmountFor)(currency);
            const maxAmount = 1000;
            if (amount < minAmount || amount > maxAmount) {
                res.status(400).json({
                    message: 'Invalid amount',
                    error: `Amount must be between ${minAmount} and ${maxAmount}`
                });
                return;
            }
            finalAmount = amount;
            finalCurrency = currency.toLowerCase();
        }
        else {
            // Fallback to default pricing if not provided (backward compatibility)
            const defaultPricing = {
                monthly: 2.75,
                yearly: 28.99,
                lifetime: 129.99
            };
            finalAmount = defaultPricing[newType];
            finalCurrency = 'gbp';
        }
        const amountInCents = Math.round(finalAmount * 100);
        // If upgrading to lifetime, use Payment Intent (one-time payment)
        // If upgrading monthly/yearly and original has auto-renewal, we should update Stripe Subscription
        // For now, we'll use Payment Intent for upgrades (user pays difference)
        // The new subscription will inherit auto-renewal preference from original
        const paymentResult = await (0, stripeService_1.createSubscriptionPaymentIntent)({
            amount: amountInCents,
            currency: finalCurrency,
            metadata: {
                userId: userId.toString(),
                subscriptionType: newType,
                action: 'upgrade',
                originalSubscriptionId: subscription._id.toString()
            }
        });
        if (!paymentResult.success) {
            res.status(500).json({
                message: 'Failed to create payment intent',
                error: paymentResult.error
            });
            return;
        }
        res.status(200).json({
            message: 'Upgrade payment intent created successfully',
            status: 200,
            payment: {
                paymentIntentId: paymentResult.paymentIntentId,
                clientSecret: paymentResult.clientSecret,
                publishableKey: process.env.STRIPE_PUBLISH_KEY
            },
            subscription: {
                id: subscription._id,
                currentType: subscription.type,
                newType,
                amount: finalAmount,
                currency: finalCurrency.toUpperCase(),
                // Preserve auto-renewal status for monthly/yearly upgrades
                preserveAutoRenew: subscription.autoRenew && (newType === 'monthly' || newType === 'yearly')
            }
        });
    }
    catch (error) {
        console.error('Error creating upgrade payment intent:', error);
        res.status(500).json({
            message: 'Failed to create upgrade payment intent',
            error: 'Internal server error'
        });
    }
});
// Confirm subscription renewal/upgrade payment
exports.confirmSubscriptionPayment = (0, express_async_handler_1.default)(async (req, res) => {
    var _a, _b;
    try {
        const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a._id;
        const { subscriptionId, paymentIntentId, action, newType, amount, currency, paymentMethodId } = req.body;
        if (!userId) {
            res.status(401).json({
                message: 'Authentication required',
                error: 'User not authenticated'
            });
            return;
        }
        if (!subscriptionId || !paymentIntentId || !action || amount === undefined) {
            res.status(400).json({
                message: 'Subscription ID, payment intent ID, action, and amount are required',
                error: 'Invalid request body'
            });
            return;
        }
        const subscription = await Subscription_1.default.findOne({
            _id: subscriptionId,
            userId,
        });
        if (!subscription) {
            res.status(404).json({
                message: 'Subscription not found',
                error: 'Subscription does not exist'
            });
            return;
        }
        const canConfirm = subscription.status === 'active' ||
            subscription.status === 'expired' ||
            subscription.status === 'cancelled';
        if (!canConfirm) {
            res.status(404).json({
                message: 'Active subscription not found',
                error: 'Subscription does not exist or is not active'
            });
            return;
        }
        // Use amount and currency from frontend, or fallback to subscription's original values
        const startDate = new Date();
        const endDate = new Date();
        const amountPaid = amount; // Use amount from frontend request
        const finalCurrency = currency ? currency.toLowerCase() : (subscription.currency || 'gbp');
        const subscriptionType = action === 'upgrade' && newType ? newType : subscription.type;
        if (action === 'renewal') {
            // Extend current subscription
            if (subscription.type === 'monthly') {
                endDate.setMonth(endDate.getMonth() + 1);
            }
            else if (subscription.type === 'yearly') {
                endDate.setFullYear(endDate.getFullYear() + 1);
            }
        }
        else if (action === 'upgrade' && newType) {
            // Upgrade to new type
            if (newType === 'monthly') {
                endDate.setMonth(endDate.getMonth() + 1);
            }
            else if (newType === 'yearly') {
                endDate.setFullYear(endDate.getFullYear() + 1);
            }
            else if (newType === 'lifetime') {
                endDate.setFullYear(endDate.getFullYear() + 100);
            }
        }
        // Save payment method to customer if provided (for future auto-renewals)
        if (paymentMethodId && (subscriptionType === 'monthly' || subscriptionType === 'yearly')) {
            try {
                const user = await User_1.default.findById(userId);
                if (user && user.email) {
                    // Get or create Stripe customer
                    const customerResult = await (0, stripeService_1.getOrCreateCustomer)(user.email, user.firstName || user.email);
                    if (!('error' in customerResult)) {
                        // Save payment method to customer
                        const savePmResult = await (0, stripeService_1.savePaymentMethodToCustomer)(paymentMethodId, customerResult.customerId);
                        if (savePmResult.success) {
                            console.log(`Payment method ${paymentMethodId} saved to customer ${customerResult.customerId} for future auto-renewals`);
                        }
                        else {
                            console.warn(`Could not save payment method ${paymentMethodId} to customer ${customerResult.customerId}: ${savePmResult.error}`);
                        }
                    }
                }
            }
            catch (pmError) {
                console.error('Error saving payment method to customer:', pmError);
                // Don't fail the subscription if saving payment method fails
            }
        }
        // Determine auto-renewal status
        let autoRenewStatus = subscription.autoRenew;
        if (action === 'upgrade' && subscriptionType === 'lifetime') {
            autoRenewStatus = false; // Lifetime doesn't auto-renew
        }
        // Reactivation/renewal must update the same subscription row in place.
        // Creating a new row here causes duplicate stripeSubscriptionId rows and
        // inconsistent dashboard/public-profile state.
        subscription.type = subscriptionType;
        subscription.status = 'active';
        subscription.startDate = startDate;
        subscription.endDate = endDate;
        subscription.paymentIntentId = paymentIntentId;
        subscription.amountPaid = amountPaid;
        // Someone who started on the free plan and has now actually paid is no longer a free
        // subscriber. Clearing this keeps the dashboard from still calling it a Free Plan, and
        // lets their payment count towards revenue like any other.
        if (amountPaid > 0) {
            subscription.isFree = false;
        }
        subscription.currency = finalCurrency;
        subscription.autoRenew = autoRenewStatus;
        subscription.endedDueToPaymentFailure = false;
        await subscription.save();
        // If Stripe subscription was cancelled/deleted after failed retries, recreate recurring billing
        // so next month's auto-renew works and DB remains synced with Stripe.
        if ((subscriptionType === 'monthly' || subscriptionType === 'yearly') && autoRenewStatus) {
            try {
                let stripeSubStatus = null;
                let stripeSubExists = false;
                if (subscription.stripeSubscriptionId) {
                    const stripeSub = await (0, stripeService_1.getStripeSubscription)(subscription.stripeSubscriptionId);
                    stripeSubExists = !!stripeSub;
                    stripeSubStatus = (stripeSub === null || stripeSub === void 0 ? void 0 : stripeSub.status) || null;
                }
                const needsNewStripeSubscription = !subscription.stripeSubscriptionId ||
                    (subscription.stripeSubscriptionId && !stripeSubExists) ||
                    stripeSubStatus === 'canceled' ||
                    stripeSubStatus === 'incomplete_expired' ||
                    stripeSubStatus === 'unpaid';
                if (needsNewStripeSubscription) {
                    const user = await User_1.default.findById(userId);
                    if (user === null || user === void 0 ? void 0 : user.email) {
                        const interval = subscriptionType === 'yearly' ? 'year' : 'month';
                        const amountInCents = Math.round(amountPaid * 100);
                        const billingCycleAnchorUnix = Math.floor(endDate.getTime() / 1000);
                        // Prefer customer/payment-method from the successful reactivation payment.
                        // This avoids detached/unattached payment method issues on Stripe.
                        let resolvedCustomerId;
                        let resolvedPaymentMethodId = paymentMethodId;
                        const piCtx = await (0, stripeService_1.getPaymentIntentContext)(paymentIntentId);
                        if (piCtx.success && piCtx.status === 'succeeded') {
                            resolvedCustomerId = piCtx.customerId;
                            if (piCtx.paymentMethodId) {
                                resolvedPaymentMethodId = piCtx.paymentMethodId;
                            }
                        }
                        const newStripeSub = await (0, stripeService_1.createStripeSubscription)({
                            customerId: resolvedCustomerId,
                            customerEmail: user.email,
                            customerName: user.firstName || user.email,
                            amount: amountInCents,
                            currency: finalCurrency,
                            interval,
                            paymentMethodId: resolvedPaymentMethodId,
                            billingCycleAnchorUnix,
                            metadata: {
                                userId: userId.toString(),
                                subscriptionId: subscription._id.toString(),
                                subscriptionType,
                                qrCodeId: (_b = subscription.qrCodeId) === null || _b === void 0 ? void 0 : _b.toString(),
                            },
                        });
                        if (newStripeSub.success && newStripeSub.subscriptionId) {
                            subscription.stripeSubscriptionId = newStripeSub.subscriptionId;
                            await subscription.save();
                            console.log(`✅ Recreated Stripe subscription for auto-renew: ${newStripeSub.subscriptionId} (dbSubId=${subscription._id})`);
                        }
                        else {
                            console.warn(`⚠️ Could not recreate Stripe subscription for auto-renew (dbSubId=${subscription._id}): ${newStripeSub.error}`);
                        }
                    }
                }
                else if (action === 'upgrade' && subscription.stripeSubscriptionId) {
                    // Keep Stripe's recurring plan aligned with DB when user changes monthly/yearly plan.
                    const interval = subscriptionType === 'yearly' ? 'year' : 'month';
                    const amountInCents = Math.round(amountPaid * 100);
                    const stripeUpdateResult = await (0, stripeService_1.updateStripeSubscription)(subscription.stripeSubscriptionId, undefined, amountInCents, interval);
                    if (stripeUpdateResult.success) {
                        console.log(`✅ Updated Stripe subscription plan after upgrade: ${subscription.stripeSubscriptionId} (dbSubId=${subscription._id})`);
                    }
                    else {
                        console.warn(`⚠️ Could not update Stripe subscription plan after upgrade (dbSubId=${subscription._id}): ${stripeUpdateResult.error}`);
                    }
                }
            }
            catch (stripeSyncError) {
                console.error('Error syncing Stripe auto-renew subscription after reactivation:', stripeSyncError);
            }
        }
        // Send subscription notification email (non-blocking)
        try {
            const user = await User_1.default.findById(userId);
            if (user && user.email) {
                await (0, emailService_1.sendSubscriptionNotificationEmail)(user.email, {
                    customerName: user.firstName || 'Valued Customer',
                    action: action,
                    planType: action === 'upgrade' && newType ? newType : subscription.type,
                    amount: amountPaid,
                    validUntil: endDate.toLocaleDateString('en-GB'),
                    paymentDate: new Date().toLocaleDateString('en-GB')
                });
            }
        }
        catch (emailError) {
            console.error('Failed to send subscription notification email:', emailError);
            // Don't fail the subscription if email fails
        }
        res.status(200).json({
            message: `Subscription ${action} confirmed successfully`,
            status: 200,
            subscription: {
                id: subscription._id,
                type: subscription.type,
                endDate: subscription.endDate,
                status: subscription.status
            }
        });
    }
    catch (error) {
        console.error('Error confirming subscription payment:', error);
        res.status(500).json({
            message: 'Failed to confirm subscription payment',
            error: 'Internal server error'
        });
    }
});
