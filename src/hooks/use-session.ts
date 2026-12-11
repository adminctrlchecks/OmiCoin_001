import { useQuery } from "@tanstack/react-query";
import { useHydrated } from "@tanstack/react-router";
import { sessionQuery } from "@/lib/session";

// Display-only session state (header, inline "sign in" prompts). Page access is enforced by the
// _authenticated route gate and, for data, by the server and database themselves.
// The server never knows the session (httpOnly cookie, no SSR prefetch), so until this component has
// hydrated report "not known yet", exactly as the server rendered it. Otherwise a session that resolves
// before a lazy route hydrates makes the browser's first render differ from the server HTML (React #418).
export function useSession() {
  const hydrated = useHydrated();
  const q = useQuery(sessionQuery);
  return { user: hydrated ? (q.data ?? null) : null, ready: hydrated && !q.isPending };
}
