import { z } from "zod";

export const tradeCodeSchema = z.enum([
  "INSUFFICIENT_CASH", "INSUFFICIENT_COINS", "INSUFFICIENT_SUPPLY", "TRADING_PAUSED", "WALLET_FROZEN",
  "INVALID_AMOUNT", "PRICE_CHANGED", "RATE_LIMITED", "NOT_SIGNED_IN", "NO_WALLET", "INVALID_REQUEST",
  "CURRENCY_UNAVAILABLE",
]);
export type TradeCode = z.infer<typeof tradeCodeSchema>;
const integer = z.number().int().nonnegative().safe();
const currency = z.string().regex(/^[A-Z]{3,5}$/);
// Money fields named *_cents are minor units of `currency` (cents for USD, satoshis for BTC).
export const serverQuoteSchema = z.object({
  ok: z.literal(true), type: z.enum(["BUY", "SELL"]), amount: integer,
  currency: currency.default("USD"), fx_rate_id: integer.optional(), units_per_usd: integer.default(100),
  price_version_id: integer, price_cents: integer, fee_bps: integer,
  subtotal_cents: integer, fee_cents: integer, total_cents: integer,
  valid_until: z.string().datetime(),
});
export type ServerQuote = z.infer<typeof serverQuoteSchema>;
export const quoteResultSchema = z.union([
  serverQuoteSchema, z.object({ ok: z.literal(false), code: tradeCodeSchema }),
]);
export const executionResultSchema = z.union([
  z.object({ ok: z.literal(true), replayed: z.boolean().optional(), tx: z.object({
    idx: integer, txid: z.string(), type: z.string(), wallet: z.string(), amount: integer,
    price_cents: integer, fee_cents: integer, total_cents: integer, coins_after: integer,
    cash_after_cents: integer, timestamp: z.string(), prev_hash: z.string(), currency: currency.default("USD"),
  }) }),
  z.object({ ok: z.literal(false), code: tradeCodeSchema, currency: currency.optional(), quote: quoteResultSchema.optional() }),
]);
// Orders saved before currencies existed have neither field; they were USD orders.
export const pendingOrderSchema = z.object({
  userId: z.string(), type: z.enum(["BUY", "SELL"]), amount: integer,
  currency: currency.default("USD"), fxRateId: integer.optional(),
  priceVersionId: integer, idempotencyKey: z.string().uuid(),
});
export type PendingOrder = z.infer<typeof pendingOrderSchema>;
export const quoteIsFresh = (q: ServerQuote, now: number) => Date.parse(q.valid_until) > now;

export function tradeMessage(code: TradeCode, currency = "USD"): string {
  const messages: Record<TradeCode, string> = {
    INSUFFICIENT_CASH: `Your ${currency} balance isn't enough for this order, including the fee.`,
    INSUFFICIENT_COINS: "You don't own enough OMI to sell that amount.",
    INSUFFICIENT_SUPPLY: "The treasury doesn't have enough OMI left for this order.",
    TRADING_PAUSED: "Trading is paused. Please try again later.",
    WALLET_FROZEN: "Your wallet is frozen, so it can't trade right now. Contact the Omicoin team.",
    INVALID_AMOUNT: "Enter a whole amount from 1 to 1,000,000 OMI.",
    PRICE_CHANGED: "The price, fee or exchange rate changed. Review the new quote, then confirm again. No trade was made.",
    RATE_LIMITED: "Too many trade attempts. Please wait until the next minute and try again.",
    NOT_SIGNED_IN: "Your session expired. Please sign in again.",
    NO_WALLET: "Your wallet isn't ready yet. Refresh the page and try again.",
    INVALID_REQUEST: "This order couldn't be accepted. Please refresh and try again.",
    CURRENCY_UNAVAILABLE: `Trading in ${currency} isn't available right now. Choose another currency.`,
  };
  return messages[code];
}