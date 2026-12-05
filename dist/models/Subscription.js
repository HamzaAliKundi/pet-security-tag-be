"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const SubscriptionSchema = new mongoose_1.Schema({
    userId: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    qrCodeId: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'QRCode',
        required: false // Optional - subscription covers all user's tags, first QR code is linked as reference
    },
    type: {
        type: String,
        enum: ['monthly', 'yearly', 'lifetime'],
        required: true
    },
    status: {
        type: String,
        enum: ['active', 'expired', 'cancelled'],
        default: 'active'
    },
    startDate: {
        type: Date,
        required: true,
        default: Date.now
    },
    endDate: {
        type: Date,
        required: true
    },
    stripeSubscriptionId: {
        type: String,
        trim: true
    },
    paymentIntentId: {
        type: String,
        trim: true
    },
    amountPaid: {
        type: Number,
        required: true,
        min: 0
    },
    currency: {
        type: String,
        default: 'eur',
        lowercase: true
    },
    autoRenew: {
        type: Boolean,
        default: true
    },
    isFree: {
        type: Boolean,
        default: false
    },
    endedDueToPaymentFailure: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});
// Index for efficient queries
SubscriptionSchema.index({ userId: 1, qrCodeId: 1 });
SubscriptionSchema.index({ endDate: 1, status: 1 });
exports.default = mongoose_1.default.model('Subscription', SubscriptionSchema);
