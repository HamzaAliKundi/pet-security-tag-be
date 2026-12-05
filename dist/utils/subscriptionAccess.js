"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.minimumCustomAmountFor = exports.DEFAULT_MINIMUM_CUSTOM_AMOUNT = exports.MINIMUM_CUSTOM_AMOUNT = exports.findActiveAccessSubscription = exports.activeAccessSubscriptionFilter = void 0;
const Subscription_1 = __importDefault(require("../models/Subscription"));
/**
 * One place that answers "does this user currently have access?".
 *
 * Before pay-what-you-can, access was decided inline in seven different places with
 * `amountPaid: { $gt: 0 }`, which quietly conflated two different questions:
 *
 *   - "Does this user have access?"   -> a free subscriber must answer YES
 *   - "Has this user paid us money?"  -> a free subscriber must answer NO
 *
 * Those are now separate. Access lives here and ignores the amount; revenue reporting
 * in the admin controllers keeps its own `amountPaid > 0` filter and is intentionally
 * untouched, so free subscribers never show up as income.
 *
 * Note the amount is still not what grants access. Older rows exist with `amountPaid: 0`
 * that were duplicates/artefacts rather than deliberate free subscriptions; they have no
 * `isFree` flag, so they stay excluded exactly as they were before.
 */
/** A subscription grants access if it was actually paid for, or is explicitly free. */
const GRANTS_ACCESS = {
    $or: [{ amountPaid: { $gt: 0 } }, { isFree: true }],
};
/**
 * Build the filter for an access-granting subscription. Exported separately so callers
 * that need to merge it into a larger query (or count) don't have to restate the rule.
 */
const activeAccessSubscriptionFilter = (userId, options = {}) => {
    const { requireNotExpired = true, excludeEndedDueToPaymentFailure = false } = options;
    const filter = {
        userId,
        status: 'active',
        ...GRANTS_ACCESS,
    };
    if (requireNotExpired) {
        filter.endDate = { $gt: new Date() };
    }
    if (excludeEndedDueToPaymentFailure) {
        filter.endedDueToPaymentFailure = { $ne: true };
    }
    return filter;
};
exports.activeAccessSubscriptionFilter = activeAccessSubscriptionFilter;
/**
 * The user's current access-granting subscription, or null if they have none.
 *
 * The return type is left to inference so callers get Mongoose's hydrated document,
 * exactly as they did when each site called Subscription.findOne directly.
 */
const findActiveAccessSubscription = (userId, options = {}) => Subscription_1.default.findOne((0, exports.activeAccessSubscriptionFilter)(userId, options));
exports.findActiveAccessSubscription = findActiveAccessSubscription;
/**
 * Smallest custom amount we accept, per currency. Below this the amount is meaningless
 * noise — and since paying nothing is an option anyway, there's no reason to take 1p.
 * Enforced on the server so it can't be bypassed by editing the request.
 */
exports.MINIMUM_CUSTOM_AMOUNT = {
    gbp: 1,
    usd: 1,
    cad: 1,
};
exports.DEFAULT_MINIMUM_CUSTOM_AMOUNT = 1;
const minimumCustomAmountFor = (currency) => { var _a; return (_a = exports.MINIMUM_CUSTOM_AMOUNT[(currency || '').toLowerCase()]) !== null && _a !== void 0 ? _a : exports.DEFAULT_MINIMUM_CUSTOM_AMOUNT; };
exports.minimumCustomAmountFor = minimumCustomAmountFor;
