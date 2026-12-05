import mongoose, { Document, Schema } from 'mongoose';

export interface ISubscription extends Document {
  userId: string;
  qrCodeId?: string; // Optional - first QR code linked to subscription, but subscription covers all user's tags (up to 5)
  type: 'monthly' | 'yearly' | 'lifetime';
  status: 'active' | 'expired' | 'cancelled';
  startDate: Date;
  endDate: Date;
  stripeSubscriptionId?: string;
  paymentIntentId?: string;
  amountPaid: number;
  currency: string;
  autoRenew: boolean;
  /**
   * True for a "pay nothing" subscription: the customer told us they can't afford it,
   * so they get the same full access without being charged.
   *
   * This is deliberately an explicit flag rather than just `amountPaid === 0`. Older
   * data contains £0 rows that were duplicates/artefacts and must NOT grant access,
   * so access is decided by this flag or a real payment — never by the amount alone.
   * It also keeps free users out of revenue reporting, which still filters on
   * `amountPaid > 0`.
   */
  isFree?: boolean;
  /** Set when renewal payment fails after retries; used for dashboard copy only */
  endedDueToPaymentFailure?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionSchema: Schema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  qrCodeId: {
    type: Schema.Types.ObjectId,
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

export default mongoose.model<ISubscription>('Subscription', SubscriptionSchema);

