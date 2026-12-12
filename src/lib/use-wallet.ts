import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { createWalletFn } from "@/server/data-fns";
import { fetchMyWallet, type Wallet } from "./omi-queries";

// The signed-in account owns exactly one wallet. create_wallet is idempotent: it returns the
// existing wallet or creates the first one, so calling it again never makes a second wallet.
async function loadOrCreate(): Promise<Wallet> {
  const existing = await fetchMyWallet();
  if (existing) return existing;
  await createWalletFn();
  // Read it back so the new wallet arrives with all its currency balances.
  const created = await fetchMyWallet();
  if (!created) throw new Error("Your wallet could not be created.");
  return created;
}

export function useWallet() {
  const { user, ready } = useSession();
  const verified = !!user?.email_confirmed_at;
  const q = useQuery({
    queryKey: ["wallet", user?.id],
    queryFn: () => {
      if (!user) throw new Error("Please sign in first.");
      return loadOrCreate();
    },
    enabled: verified,
    refetchInterval: 5000,
  });
  const wallet = q.data ?? null;
  return {
    user,
    ready,
    key: wallet ? { address: wallet.address } : null,
    wallet,
    refetch: q.refetch,
    error: q.isError ? "Your wallet could not be loaded. Refresh the page or sign in again." : user && !verified ? "Confirm your email address to get your wallet." : null,
  };
}
