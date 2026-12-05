/**
 * Currency symbols for the admin tables.
 *
 * Orders carry a shipping country, while subscriptions and payment history carry a
 * currency code, so there are two entry points for the same question. Both default to
 * GBP, which is what the rest of the app treats as the base currency.
 */

const GBP = '£';
const USD = '$';

/** e.g. "UK" / "United States" / "Canada" -> the symbol to print. */
export const currencySymbolForCountry = (country: string | undefined | null): string => {
  if (!country) return GBP;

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

/** e.g. "gbp" / "usd" / "cad" -> the symbol to print. */
export const currencySymbolForCurrency = (currency: string | undefined | null): string => {
  if (!currency) return GBP;

  switch (currency.toLowerCase().trim()) {
    case 'usd':
    case 'cad':
      return USD;
    default:
      return GBP;
  }
};
