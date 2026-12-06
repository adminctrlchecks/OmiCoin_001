import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { executeTradeFn, getQuoteFn } from "@/server/data-fns";
import type { LedgerRow } from "./omi";
import {
  executionResultSchema, pendingOrderSchema, quoteIsFresh, quoteResultSchema, tradeMessage,
  type PendingOrder,
} from "./trade-contract";

const storageKey = "omi_pending_order";
export function useTrade(type: "BUY" | "SELL", amount: number, valid: boolean, userId: string | undefined) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<LedgerRow | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef<PendingOrder | null>(null);
  const quoteKey = ["trade-quote", type, amount] as const;
  const quote = useQuery({
    queryKey: quoteKey,
    queryFn: async () => {
      let data: unknown;
      try { data = await getQuoteFn({ data: { type, amount } }); } catch { throw new Error("The quote couldn't be loaded. Please try again."); }
      return quoteResultSchema.parse(data);
    },
    enabled: valid, staleTime: 20_000, refetchInterval: 25_000,
  });

  useEffect(() => {
    pending.current = null;
    setUncertain(false);
    if (!userId) return;
    try {
      const saved = sessionStorage.getItem(storageKey);
      const parsed = saved ? pendingOrderSchema.safeParse(JSON.parse(saved)) : null;
      if (parsed?.success && parsed.data.userId === userId) {
        pending.current = parsed.data;
        setUncertain(true);
        setError("An order's result is still unknown. Retry that order to check it safely without trading twice.");
      }
    } catch { /* Storage can be unavailable; same-page retries still retain the key. */ }
  }, [userId]);

  function clearPending() {
    pending.current = null;
    setUncertain(false);
    try { sessionStorage.removeItem(storageKey); } catch { /* Optional recovery storage. */ }
  }

  const execute = useMutation({
    mutationFn: async (order: PendingOrder) => {
      const data = await executeTradeFn({ data: {
        type: order.type, amount: order.amount, priceVersionId: order.priceVersionId, idempotencyKey: order.idempotencyKey,
      } });
      return executionResultSchema.parse(data);
    },
    onSuccess: (result, order) => {
      clearPending();
      if (!result.ok) {
        setError(tradeMessage(result.code));
        if (result.code === "PRICE_CHANGED" && result.quote) {
          qc.setQueryData(["trade-quote", order.type, order.amount], result.quote);
          void qc.invalidateQueries({ queryKey: ["config"] });
        }
        return;
      }
      setError(null);
      setReceipt(result.tx);
      for (const name of ["wallet", "ledger", "stats"]) void qc.invalidateQueries({ queryKey: [name] });
    },
    onError: () => {
      setUncertain(true);
      setError("We couldn't confirm the result. Retry this same order to check it safely without trading twice.");
    },
  });

  async function submit() {
    if (execute.isPending || !userId) return;
    if (pending.current?.userId === userId) { execute.mutate(pending.current); return; }
    if (!valid) { setError(tradeMessage("INVALID_AMOUNT")); return; }
    const q = quote.data;
    if (!q) { setError("Wait for your quote to load, then confirm again."); return; }
    if (!q.ok) { setError(tradeMessage(q.code)); return; }
    if (!quoteIsFresh(q, Date.now())) {
      await quote.refetch();
      setError("Your quote expired. Review the refreshed quote, then confirm again.");
      return;
    }
    const order: PendingOrder = { userId, type, amount, priceVersionId: q.price_version_id, idempotencyKey: crypto.randomUUID() };
    pending.current = order;
    try { sessionStorage.setItem(storageKey, JSON.stringify(order)); } catch { /* Same-page retry remains safe. */ }
    setError(null);
    execute.mutate(order);
  }
  const serverQuote = quote.data?.ok ? quote.data : null;
  return {
    submit, receipt, setReceipt, error: error ?? (quote.isError ? "The quote couldn't be loaded. Please try again." : quote.data && !quote.data.ok ? tradeMessage(quote.data.code) : null),
    clearError: () => setError(null), quote: serverQuote, quoteLoading: quote.isFetching,
    pending: execute.isPending, uncertain, locked: execute.isPending || uncertain,
  };
}