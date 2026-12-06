-- service_role is a NOLOGIN compatibility name left over from the first migrations, which granted it ALL on every
-- table and EXECUTE on several functions. Nobody can log in as it and omicoin_app cannot SET ROLE to it, but the
-- rights are a trap if that ever changes. Nothing in this stack uses the role (the integrity check runs as the
-- migration owner and only sets a JWT claim), so remove everything it holds in public. The owner, anon,
-- authenticated and PUBLIC grants are untouched.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM service_role;
