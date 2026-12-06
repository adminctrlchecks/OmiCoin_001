import { queryOptions } from "@tanstack/react-query";
import { getCurrentUser, type PublicUser } from "@/server/auth-fns";

export type SessionUser = PublicUser;

// The signed-in user comes from the server (an httpOnly cookie the browser can't read). Polling once a
// minute lets the app notice an expired session; __root.tsx is the only place that reacts to changes.
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: () => getCurrentUser(),
  staleTime: 30_000,
  refetchInterval: 60_000,
});
