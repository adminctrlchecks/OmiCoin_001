import { useQuery } from "@tanstack/react-query";
import { sessionQuery } from "@/lib/session";

// Display-only session state (header, inline "sign in" prompts). Page access is enforced by the
// _authenticated route gate and, for data, by the server and database themselves.
export function useSession() {
  const q = useQuery(sessionQuery);
  return { user: q.data ?? null, ready: !q.isPending };
}
