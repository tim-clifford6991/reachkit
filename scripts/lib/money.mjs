/** Cents as the scripts print them: `12.30¢`. @param {number} amount */
export const cents = (amount) => `${amount.toFixed(2)}¢`;

/** The same cents in dollars: `$0.12`. @param {number} amount */
export const dollars = (amount) => `$${(amount / 100).toFixed(2)}`;
