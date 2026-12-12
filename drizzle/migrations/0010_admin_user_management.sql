-- Admin user management: list users, read one user's details, and grant or remove the admin role.
-- Every function checks has_role(auth.uid(), 'admin'). Nothing here returns password hashes, session tokens or
-- email links. Role changes need a reason, are written to the append-only audit log, cannot touch the caller's
-- own account, need a confirmed email to grant, and never remove the last admin.

-- ---- list users (newest first), searchable by email, display name or wallet address --------------------------
CREATE FUNCTION public.admin_users(p_search text DEFAULT '', p_limit integer DEFAULT 50)
RETURNS TABLE (user_id uuid, email text, display_name text, is_admin boolean, created_at timestamptz,
               email_confirmed boolean, last_sign_in_at timestamptz, address text, coins bigint, frozen boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE term text := '%' || regexp_replace(coalesce(p_search, ''), '[^A-Za-z0-9@._ -]', '', 'g') || '%';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  RETURN QUERY
    SELECT u.id, u.email::text, p.display_name, public.has_role(u.id, 'admin'), u.created_at,
           u.email_confirmed_at IS NOT NULL, u.last_sign_in_at, w.address, w.coins, w.frozen
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.user_id = u.id
    LEFT JOIN public.wallets w ON w.user_id = u.id
    WHERE u.email ILIKE term OR coalesce(p.display_name, '') ILIKE term OR coalesce(w.address, '') ILIKE term
    ORDER BY u.created_at DESC
    LIMIT least(greatest(p_limit, 1), 200);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_users(text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_users(text, integer) TO authenticated;

-- ---- one user's details: account, sign-in activity, wallet, every balance and the last 10 transactions -------
CREATE FUNCTION public.admin_user_detail(p_user_id uuid) RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE u auth.users; w public.wallets; res json;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  SELECT * INTO u FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
  SELECT * INTO w FROM public.wallets WHERE user_id = p_user_id;
  SELECT json_build_object(
    'user_id', u.id, 'email', u.email, 'is_admin', public.has_role(u.id, 'admin'), 'is_self', u.id = auth.uid(),
    'display_name', (SELECT display_name FROM public.profiles WHERE user_id = u.id),
    'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at,
    'active_sessions', (SELECT count(*) FROM auth.sessions s WHERE s.user_id = u.id AND s.expires_at > now()),
    'last_seen_at', (SELECT max(s.last_seen_at) FROM auth.sessions s WHERE s.user_id = u.id),
    'wallet', CASE WHEN w.address IS NULL THEN NULL ELSE json_build_object(
      'address', w.address, 'coins', w.coins, 'frozen', w.frozen, 'frozen_reason', w.frozen_reason, 'created_at', w.created_at,
      'balances', (SELECT json_object_agg(c.code, CASE WHEN c.code = 'USD' THEN w.cash_cents ELSE coalesce(b.amount, 0) END ORDER BY c.sort)
                   FROM public.currencies c LEFT JOIN public.wallet_balances b ON b.wallet = w.address AND b.currency = c.code),
      'transactions', (SELECT count(*) FROM public.ledger l WHERE l.wallet = w.address),
      'recent', coalesce((SELECT json_agg(r ORDER BY r.idx DESC) FROM (
        SELECT l.idx, l.txid, l.type, l.amount, l.currency, l.total_cents, l."timestamp"
        FROM public.ledger l WHERE l.wallet = w.address ORDER BY l.idx DESC LIMIT 10) r), '[]'::json)) END
  ) INTO res;
  RETURN res;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_user_detail(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_user_detail(uuid) TO authenticated;

-- ---- grant or remove the admin role -------------------------------------------------------------------------
CREATE FUNCTION public.set_user_admin(p_user_id uuid, p_make_admin boolean, p_reason text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u auth.users; was_admin boolean; admins integer;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_make_admin IS NULL OR char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  IF p_user_id IS NOT DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'You can''t change your own role. Ask another admin.'; END IF;
  -- One role change at a time, so two admins can't remove each other and leave nobody in charge.
  PERFORM pg_advisory_xact_lock(hashtext('omi_user_roles'));
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;   -- still an admin after waiting
  SELECT * INTO u FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
  was_admin := public.has_role(u.id, 'admin');
  IF p_make_admin THEN
    IF was_admin THEN RAISE EXCEPTION 'This user is already an admin.'; END IF;
    IF u.email_confirmed_at IS NULL THEN RAISE EXCEPTION 'This user must confirm their email before becoming an admin.'; END IF;
    INSERT INTO public.user_roles (user_id, role) VALUES (u.id, 'admin');
  ELSE
    IF NOT was_admin THEN RAISE EXCEPTION 'This user is not an admin.'; END IF;
    SELECT count(*) INTO admins FROM public.user_roles WHERE role = 'admin';
    IF admins <= 1 THEN RAISE EXCEPTION 'The last admin can''t be removed.'; END IF;
    DELETE FROM public.user_roles WHERE user_id = u.id AND role = 'admin';
  END IF;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), CASE WHEN p_make_admin THEN 'role.grant_admin' ELSE 'role.remove_admin' END,
            jsonb_build_object('user_id', u.id, 'email', u.email, 'is_admin', was_admin),
            jsonb_build_object('user_id', u.id, 'email', u.email, 'is_admin', p_make_admin, 'reason', btrim(p_reason)));
  RETURN json_build_object('user_id', u.id, 'is_admin', p_make_admin);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_user_admin(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_user_admin(uuid, boolean, text) TO authenticated;
