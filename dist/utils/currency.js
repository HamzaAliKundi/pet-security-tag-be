"use strict";
/**
 * Currency symbols for the admin tables.
 *
 * Orders carry a shipping country, while subscriptions and payment history carry a
 * currency code, so there are two entry points for the same question. Both default to
 * GBP, which is what the rest of the app treats as the base currency.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.currencySymbolForCurrency = exports.currencySymbolForCountry = void 0;
const GBP = '£';
const USD = '$';
/** e.g. "UK" / "United States" / "Canada" -> the symbol to print. */
const currencySymbolForCountry = (country) => {
    if (!country)
        return GBP;
    const normalized = country.toLowerCase().trim();
    if (normalized === 'united states' || normalized === 'usa' || normalized === 'us') {
        return USD;
    }
    if (normalized === 'canada' || normalized === 'ca') {
        return USD;
    }
    // United Kingdom, Europe and anything else we don't recognise.
    return GBP;
};
exports.currencySymbolForCountry = currencySymbolForCountry;
/** e.g. "gbp" / "usd" / "cad" -> the symbol to print. */
const currencySymbolForCurrency = (currency) => {
    if (!currency)
        return GBP;
    switch (currency.toLowerCase().trim()) {
        case 'usd':
        case 'cad':
            return USD;
        default:
            return GBP;
    }
};
exports.currencySymbolForCurrency = currencySymbolForCurrency;
