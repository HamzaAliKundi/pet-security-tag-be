"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPaymentStats = exports.getPaymentById = exports.getPayments = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const UserPetTagOrder_1 = __importDefault(require("../../models/UserPetTagOrder"));
const PetTagOrder_1 = __importDefault(require("../../models/PetTagOrder"));
const Subscription_1 = __importDefault(require("../../models/Subscription"));
const Payment_1 = __importDefault(require("../../models/Payment"));
const currency_1 = require("../../utils/currency");
// Get all payments with search, filtering, and pagination
exports.getPayments = (0, express_async_handler_1.default)(async (req, res) => {
    try {
        const { page = 1, limit = 10, search = '', status = 'all', sortBy = 'createdAt', sortOrder = 'desc' } = req.query;
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;
        // Build search query for orders
        let orderSearchQuery = {};
        let subscriptionSearchQuery = {};
        let paymentSearchQuery = {
            paymentType: 'subscription',
        };
        if (search) {
            orderSearchQuery.$or = [
                { paymentIntentId: { $regex: search, $options: 'i' } },
                { petName: { $regex: search, $options: 'i' } }
            ];
            subscriptionSearchQuery.$or = [
                { paymentIntentId: { $regex: search, $options: 'i' } },
                { stripeSubscriptionId: { $regex: search, $options: 'i' } }
            ];
            paymentSearchQuery.$or = [
                { paymentIntentId: { $regex: search, $options: 'i' } },
                { stripeSubscriptionId: { $regex: search, $options: 'i' } },
                { stripeInvoiceId: { $regex: search, $options: 'i' } },
            ];
        }
        // Build status filter for orders
        if (status && status !== 'all') {
            if (status === 'Paid') {
                orderSearchQuery.paymentStatus = 'succeeded';
                subscriptionSearchQuery.status = 'active';
                paymentSearchQuery.status = 'succeeded';
            }
            else if (status === 'Pending') {
                orderSearchQuery.paymentStatus = 'pending';
            }
            else if (status === 'Failed') {
                orderSearchQuery.paymentStatus = 'failed';
                paymentSearchQuery.status = 'failed';
            }
            else if (status === 'Refunded') {
                orderSearchQuery.paymentStatus = 'cancelled';
                subscriptionSearchQuery.status = 'cancelled';
            }
        }
        // Build sort object
        const sortObj = {};
        sortObj[sortBy] = sortOrder === 'desc' ? -1 : 1;
        // Execute queries for all models
        const [userPayments, petPayments, subscriptions, paymentHistory] = await Promise.all([
            UserPetTagOrder_1.default.find(orderSearchQuery)
                .populate('userId', 'firstName lastName email')
                .sort(sortObj)
                .lean(),
            PetTagOrder_1.default.find(orderSearchQuery)
                .sort(sortObj)
                .lean(),
            Subscription_1.default.find({
                ...subscriptionSearchQuery,
                amountPaid: { $gt: 0 } // Only include subscriptions with actual payment (exclude duplicates with 0)
            })
                .populate('userId', 'firstName lastName email')
                .sort(sortObj)
                .lean(),
            Payment_1.default.find(paymentSearchQuery)
                .populate('userId', 'firstName lastName email')
                .sort(sortObj)
                .lean()
        ]);
        // Combine and sort all payments
        let allPayments = [...userPayments, ...petPayments, ...subscriptions, ...paymentHistory];
        // Sort combined payments
        allPayments.sort((a, b) => {
            const aValue = a[sortBy];
            const bValue = b[sortBy];
            if (sortOrder === 'desc') {
                return new Date(bValue).getTime() - new Date(aValue).getTime();
            }
            else {
                return new Date(aValue).getTime() - new Date(bValue).getTime();
            }
        });
        // Get total count for pagination
        const totalPayments = allPayments.length;
        // Check if requested page is valid
        const totalPages = Math.ceil(totalPayments / limitNum);
        // Handle case when there are no payments
        if (totalPayments === 0) {
            res.status(200).json({
                message: 'No payments found',
                status: 200,
                payments: [],
                pagination: {
                    currentPage: 1,
                    totalPages: 0,
                    totalPayments: 0,
                    paymentsPerPage: limitNum,
                    hasNextPage: false,
                    hasPrevPage: false
                }
            });
            return;
        }
        // Check if requested page is valid
        if (pageNum > totalPages) {
            res.status(400).json({
                message: 'Invalid page number',
                error: `Page ${pageNum} does not exist. Total pages: ${totalPages}`,
                status: 400
            });
            return;
        }
        // Apply pagination to combined results
        const paginatedPayments = allPayments.slice(skip, skip + limitNum);
        // Transform payments data to match frontend requirements
        const transformedPayments = paginatedPayments.map((payment) => {
            var _a, _b, _c, _d, _e, _f;
            // Check if it's a subscription payment history entry
            if (payment.paymentType === 'subscription' && payment.source) {
                const user = payment.userId;
                const subscriptionTypeLabels = {
                    monthly: 'Monthly Subscription',
                    yearly: 'Yearly Subscription',
                    lifetime: 'Lifetime Subscription'
                };
                return {
                    id: payment._id,
                    invoice: payment.stripeInvoiceId ||
                        payment.paymentIntentId ||
                        payment.stripeSubscriptionId ||
                        `PAY-${payment._id.toString().slice(-6).toUpperCase()}`,
                    customer: user ? `${user.firstName} ${user.lastName}` : 'Unknown Customer',
                    date: new Date(payment.createdAt).toLocaleDateString('en-GB'),
                    amount: `${(0, currency_1.currencySymbolForCurrency)(payment.currency)}${(payment.amount || 0).toFixed(2)}`,
                    status: payment.status === 'succeeded' ? 'Paid' : 'Failed',
                    method: 'Card',
                    petName: subscriptionTypeLabels[payment.subscriptionType] ||
                        'Subscription',
                    tagColor: 'N/A',
                    phone: (user === null || user === void 0 ? void 0 : user.email) || 'No Email',
                    street: '',
                    city: '',
                    state: '',
                    zipCode: '',
                    country: '',
                    quantity: 1,
                    paymentStatus: payment.status,
                    isDiscount: false,
                    paymentType: 'Subscription Payment',
                    subscriptionType: payment.subscriptionType,
                    createdAt: payment.createdAt,
                    updatedAt: payment.updatedAt
                };
            }
            else if (payment.type && ['monthly', 'yearly', 'lifetime'].includes(payment.type)) {
                // Subscription
                // Subscription
                const user = payment.userId;
                const subscriptionTypeLabels = {
                    monthly: 'Monthly Subscription',
                    yearly: 'Yearly Subscription',
                    lifetime: 'Lifetime Subscription'
                };
                return {
                    id: payment._id,
                    invoice: payment.paymentIntentId || payment.stripeSubscriptionId || `SUB-${payment._id.toString().slice(-6).toUpperCase()}`,
                    customer: user ? `${user.firstName} ${user.lastName}` : 'Unknown Customer',
                    date: new Date(payment.createdAt).toLocaleDateString('en-GB'),
                    amount: `${(0, currency_1.currencySymbolForCurrency)(payment.currency)}${(payment.amountPaid || 0).toFixed(2)}`,
                    status: payment.status === 'active' ? 'Paid' :
                        payment.status === 'cancelled' ? 'Refunded' : 'Failed',
                    method: 'Card',
                    petName: subscriptionTypeLabels[payment.type] || 'Subscription',
                    tagColor: 'N/A',
                    phone: (user === null || user === void 0 ? void 0 : user.email) || 'No Email',
                    street: '',
                    city: '',
                    state: '',
                    zipCode: '',
                    country: '',
                    quantity: 1,
                    paymentStatus: payment.status === 'active' ? 'succeeded' : payment.status,
                    isDiscount: false,
                    paymentType: 'Subscription',
                    subscriptionType: payment.type,
                    createdAt: payment.createdAt,
                    updatedAt: payment.updatedAt
                };
            }
            else if (payment.userId && !payment.type) {
                // UserPetTagOrder
                const user = payment.userId;
                return {
                    id: payment._id,
                    invoice: payment.paymentIntentId || `INV-${payment._id.toString().slice(-6).toUpperCase()}`,
                    customer: user ? `${user.firstName} ${user.lastName}` : 'Unknown Customer',
                    date: new Date(payment.createdAt).toLocaleDateString('en-GB'),
                    amount: `${(0, currency_1.currencySymbolForCountry)(payment.country)}${(payment.totalCostEuro || 0).toFixed(2)}`,
                    status: payment.paymentStatus === 'succeeded' ? 'Paid' :
                        payment.paymentStatus === 'pending' ? 'Pending' :
                            payment.paymentStatus === 'failed' ? 'Failed' : 'Refunded',
                    method: 'Card',
                    petName: payment.petName || 'Unknown Pet',
                    tagColor: payment.tagColor || 'Unknown',
                    phone: payment.phone || 'No Phone',
                    street: payment.street || '',
                    city: payment.city || '',
                    state: payment.state || '',
                    zipCode: payment.zipCode || '',
                    country: payment.country || '',
                    quantity: payment.quantity || 1,
                    paymentStatus: payment.paymentStatus || 'pending',
                    isDiscount: Boolean(payment.isDiscount),
                    paymentType: 'UserPetTagOrder',
                    createdAt: payment.createdAt,
                    updatedAt: payment.updatedAt
                };
            }
            else {
                // PetTagOrder
                return {
                    id: payment._id,
                    invoice: payment.paymentIntentId || `INV-${payment._id.toString().slice(-6).toUpperCase()}`,
                    customer: payment.name || 'No Name',
                    date: new Date(payment.createdAt).toLocaleDateString('en-GB'),
                    amount: `${(0, currency_1.currencySymbolForCountry)((_a = payment.shippingAddress) === null || _a === void 0 ? void 0 : _a.country)}${(payment.totalCostEuro || 0).toFixed(2)}`,
                    status: 'Paid',
                    method: 'Card',
                    petName: payment.petName || 'Unknown Pet',
                    tagColor: payment.tagColor || 'Unknown',
                    phone: payment.phone || 'No Phone',
                    street: ((_b = payment.shippingAddress) === null || _b === void 0 ? void 0 : _b.street) || '',
                    city: ((_c = payment.shippingAddress) === null || _c === void 0 ? void 0 : _c.city) || '',
                    state: ((_d = payment.shippingAddress) === null || _d === void 0 ? void 0 : _d.state) || '',
                    zipCode: ((_e = payment.shippingAddress) === null || _e === void 0 ? void 0 : _e.zipCode) || '',
                    country: ((_f = payment.shippingAddress) === null || _f === void 0 ? void 0 : _f.country) || '',
                    quantity: payment.quantity || 1,
                    paymentStatus: 'pending', // PetTagOrder doesn't have paymentStatus
                    isDiscount: Boolean(payment.isDiscount),
                    paymentType: 'PetTagOrder',
                    createdAt: payment.createdAt,
                    updatedAt: payment.updatedAt
                };
            }
        });
        res.status(200).json({
            message: 'Payments retrieved successfully',
            status: 200,
            payments: transformedPayments,
            pagination: {
                currentPage: pageNum,
                totalPages: Math.ceil(totalPayments / limitNum),
                totalPayments,
                paymentsPerPage: limitNum,
                hasNextPage: pageNum < Math.ceil(totalPayments / limitNum),
                hasPrevPage: pageNum > 1
            }
        });
    }
    catch (error) {
        console.error('Error getting payments:', error);
        res.status(500).json({
            message: 'Failed to get payments',
            error: 'Internal server error'
        });
    }
});
// Get single payment by ID
exports.getPaymentById = (0, express_async_handler_1.default)(async (req, res) => {
    var _a, _b, _c, _d, _e, _f;
    try {
        const { paymentId } = req.params;
        // Search in all three models
        let payment = await UserPetTagOrder_1.default.findById(paymentId)
            .populate('userId', 'firstName lastName email')
            .lean();
        let paymentType = 'UserPetTagOrder';
        if (!payment) {
            // If not found in UserPetTagOrder, search in PetTagOrder
            payment = await PetTagOrder_1.default.findById(paymentId).lean();
            paymentType = 'PetTagOrder';
        }
        if (!payment) {
            // If not found, search in Subscription
            payment = await Subscription_1.default.findById(paymentId)
                .populate('userId', 'firstName lastName email')
                .lean();
            paymentType = 'Subscription';
        }
        if (!payment) {
            res.status(404).json({
                message: 'Payment not found',
                error: 'Payment does not exist'
            });
            return;
        }
        let transformedPayment;
        if (paymentType === 'Subscription') {
            // Subscription
            const subscriptionPayment = payment;
            const user = subscriptionPayment.userId;
            const subscriptionTypeLabels = {
                monthly: 'Monthly Subscription',
                yearly: 'Yearly Subscription',
                lifetime: 'Lifetime Subscription'
            };
            transformedPayment = {
                id: subscriptionPayment._id,
                invoice: subscriptionPayment.paymentIntentId || subscriptionPayment.stripeSubscriptionId || `SUB-${subscriptionPayment._id.toString().slice(-6).toUpperCase()}`,
                customer: user ? `${user.firstName} ${user.lastName}` : 'Unknown Customer',
                date: new Date(subscriptionPayment.createdAt).toLocaleDateString('en-GB'),
                amount: `${(0, currency_1.currencySymbolForCurrency)(subscriptionPayment.currency)}${(subscriptionPayment.amountPaid || 0).toFixed(2)}`,
                status: subscriptionPayment.status === 'active' ? 'Paid' :
                    subscriptionPayment.status === 'cancelled' ? 'Refunded' : 'Failed',
                method: 'Card',
                petName: subscriptionTypeLabels[subscriptionPayment.type] || 'Subscription',
                tagColor: 'N/A',
                phone: (user === null || user === void 0 ? void 0 : user.email) || 'No Email',
                street: '',
                city: '',
                state: '',
                zipCode: '',
                country: '',
                quantity: 1,
                paymentStatus: subscriptionPayment.status === 'active' ? 'succeeded' : subscriptionPayment.status,
                isDiscount: false,
                paymentType: 'Subscription',
                subscriptionType: subscriptionPayment.type,
                createdAt: subscriptionPayment.createdAt,
                updatedAt: subscriptionPayment.updatedAt
            };
        }
        else if (paymentType === 'UserPetTagOrder') {
            // UserPetTagOrder
            const user = payment.userId;
            transformedPayment = {
                id: payment._id,
                invoice: payment.paymentIntentId || `INV-${payment._id.toString().slice(-6).toUpperCase()}`,
                customer: user ? `${user.firstName} ${user.lastName}` : 'Unknown Customer',
                date: new Date(payment.createdAt).toLocaleDateString('en-GB'),
                amount: `${(0, currency_1.currencySymbolForCountry)(payment.country)}${(payment.totalCostEuro || 0).toFixed(2)}`,
                status: payment.paymentStatus === 'succeeded' ? 'Paid' :
                    payment.paymentStatus === 'pending' ? 'Pending' :
                        payment.paymentStatus === 'failed' ? 'Failed' : 'Refunded',
                method: 'Card',
                petName: payment.petName || 'Unknown Pet',
                tagColor: payment.tagColor || 'Unknown',
                phone: payment.phone || 'No Phone',
                street: payment.street || '',
                city: payment.city || '',
                state: payment.state || '',
                zipCode: payment.zipCode || '',
                country: payment.country || '',
                quantity: payment.quantity || 1,
                paymentStatus: payment.paymentStatus || 'pending',
                isDiscount: Boolean(payment.isDiscount),
                paymentType: 'UserPetTagOrder',
                createdAt: payment.createdAt,
                updatedAt: payment.updatedAt
            };
        }
        else {
            // PetTagOrder
            const petPayment = payment;
            transformedPayment = {
                id: petPayment._id,
                invoice: petPayment.paymentIntentId || `INV-${petPayment._id.toString().slice(-6).toUpperCase()}`,
                customer: petPayment.name || 'No Name',
                date: new Date(petPayment.createdAt).toLocaleDateString('en-GB'),
                amount: `${(0, currency_1.currencySymbolForCountry)((_a = petPayment.shippingAddress) === null || _a === void 0 ? void 0 : _a.country)}${(petPayment.totalCostEuro || 0).toFixed(2)}`,
                status: 'Paid', // PetTagOrder orders are considered paid
                method: 'Card',
                petName: petPayment.petName || 'Unknown Pet',
                tagColor: petPayment.tagColor || 'Unknown',
                phone: petPayment.phone || 'No Phone',
                street: ((_b = petPayment.shippingAddress) === null || _b === void 0 ? void 0 : _b.street) || '',
                city: ((_c = petPayment.shippingAddress) === null || _c === void 0 ? void 0 : _c.city) || '',
                state: ((_d = petPayment.shippingAddress) === null || _d === void 0 ? void 0 : _d.state) || '',
                zipCode: ((_e = petPayment.shippingAddress) === null || _e === void 0 ? void 0 : _e.zipCode) || '',
                country: ((_f = petPayment.shippingAddress) === null || _f === void 0 ? void 0 : _f.country) || '',
                quantity: petPayment.quantity || 1,
                paymentStatus: 'pending', // PetTagOrder doesn't have paymentStatus
                isDiscount: Boolean(petPayment.isDiscount),
                paymentType: 'PetTagOrder',
                createdAt: petPayment.createdAt,
                updatedAt: petPayment.updatedAt
            };
        }
        res.status(200).json({
            message: 'Payment retrieved successfully',
            status: 200,
            payment: transformedPayment
        });
    }
    catch (error) {
        console.error('Error getting payment:', error);
        res.status(500).json({
            message: 'Failed to get payment',
            error: 'Internal server error'
        });
    }
});
// Get payment statistics
exports.getPaymentStats = (0, express_async_handler_1.default)(async (req, res) => {
    try {
        // Get counts from all three models
        const [userTotalTransactions, petTotalTransactions, subscriptionTransactions] = await Promise.all([
            UserPetTagOrder_1.default.countDocuments(),
            PetTagOrder_1.default.countDocuments(),
            Subscription_1.default.countDocuments({ amountPaid: { $gt: 0 } }) // Only count subscriptions with actual payment
        ]);
        const totalTransactions = userTotalTransactions + petTotalTransactions + subscriptionTransactions;
        // Calculate total revenue from successful payments (UserPetTagOrder has paymentStatus)
        const userRevenueData = await UserPetTagOrder_1.default.aggregate([
            {
                $match: {
                    paymentStatus: 'succeeded'
                }
            },
            {
                $group: {
                    _id: null,
                    totalRevenue: { $sum: '$totalCostEuro' }
                }
            }
        ]);
        // PetTagOrder doesn't have paymentStatus, so we'll count all as potential revenue
        const petRevenueData = await PetTagOrder_1.default.aggregate([
            {
                $group: {
                    _id: null,
                    totalRevenue: { $sum: '$totalCostEuro' }
                }
            }
        ]);
        // Subscription revenue (only those with amountPaid > 0)
        const subscriptionRevenueData = await Subscription_1.default.aggregate([
            {
                $match: {
                    amountPaid: { $gt: 0 }
                }
            },
            {
                $group: {
                    _id: null,
                    totalRevenue: { $sum: '$amountPaid' }
                }
            }
        ]);
        const userRevenue = userRevenueData.length > 0 ? userRevenueData[0].totalRevenue : 0;
        const petRevenue = petRevenueData.length > 0 ? petRevenueData[0].totalRevenue : 0;
        const subscriptionRevenue = subscriptionRevenueData.length > 0 ? subscriptionRevenueData[0].totalRevenue : 0;
        const totalRevenue = userRevenue + petRevenue + subscriptionRevenue;
        // Calculate pending amount (UserPetTagOrder has paymentStatus)
        const userPendingData = await UserPetTagOrder_1.default.aggregate([
            {
                $match: {
                    paymentStatus: 'pending'
                }
            },
            {
                $group: {
                    _id: null,
                    pendingAmount: { $sum: '$totalCostEuro' }
                }
            }
        ]);
        // PetTagOrder has status field - only count non-paid as pending
        const petPendingData = await PetTagOrder_1.default.aggregate([
            {
                $match: {
                    status: { $ne: 'paid' } // Only count non-paid orders as pending
                }
            },
            {
                $group: {
                    _id: null,
                    pendingAmount: { $sum: '$totalCostEuro' }
                }
            }
        ]);
        const userPendingAmount = userPendingData.length > 0 ? userPendingData[0].pendingAmount : 0;
        const petPendingAmount = petPendingData.length > 0 ? petPendingData[0].pendingAmount : 0;
        const pendingAmount = userPendingAmount + petPendingAmount;
        res.status(200).json({
            message: 'Payment statistics retrieved successfully',
            status: 200,
            stats: {
                totalTransactions,
                totalRevenue: parseFloat(totalRevenue.toFixed(2)),
                pendingAmount: parseFloat(pendingAmount.toFixed(2))
            }
        });
    }
    catch (error) {
        console.error('Error getting payment statistics:', error);
        res.status(500).json({
            message: 'Failed to get payment statistics',
            error: 'Internal server error'
        });
    }
});
