import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

// Display-only session state (header, inline "sign in" prompts). Page access is enforced by the
// _authenticated route gate and, for data, by the database functions themselves.
export function useSession() {
  const [state, setState] = useState<{ user: User | null; ready: boolean }>({ user: null, ready: false });
  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => { if (alive) setState({ user: data.session?.user ?? null, ready: true }); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { if (alive) setState({ user: s?.user ?? null, ready: true }); });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);
  return state;
}
