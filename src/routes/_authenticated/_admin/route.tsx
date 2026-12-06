import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isAdminFn } from "@/server/data-fns";

// Admin-only pages. The database re-checks the admin role on every admin action (has_role).
export const Route = createFileRoute("/_authenticated/_admin")({
  beforeLoad: async ({ context }) => {
    const ok = await context.queryClient.fetchQuery({ queryKey: ["is-admin", context.user.id], queryFn: () => isAdminFn(), staleTime: 0 });
    if (ok !== true) throw redirect({ to: "/account", search: { denied: true } });
  },
  component: () => <Outlet />,
});
