import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { fetchMyWallet, type Wallet } from "./omi-queries";

// The signed-in account owns exactly one wallet. create_wallet is idempotent: it returns the
// existing wallet or creates the first one, so calling it again never makes a second wallet.
async function loadOrCreate(userId: string): Promise<Wallet> {
  const existing = await fetchMyWallet(userId);
  if (existing) return existing;
  const { data, error } = await supabase.rpc("create_wallet");
  if (error) throw error;
  return data as unknown as Wallet;
}

export function useWallet() {
  const { user, ready } = useSession();
  const verified = !!user?.email_confirmed_at;
  const q = useQuery({
    queryKey: ["wallet", user?.id],
    queryFn: () => {
      if (!user) throw new Error("Please sign in first.");
      return loadOrCreate(user.id);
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
