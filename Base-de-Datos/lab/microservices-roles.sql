-- Exclusivo para la base de demostración de los servicios.
\getenv auth_password HM_ROLE_AUTH_PASSWORD
\getenv billing_password HM_ROLE_BILLING_PASSWORD
\getenv operations_password HM_ROLE_OPERATIONS_PASSWORD
\getenv notifications_password HM_ROLE_NOTIFICATIONS_PASSWORD
\getenv realtime_password HM_ROLE_REALTIME_PASSWORD
BEGIN;
CREATE TEMP TABLE role_credentials (domain text PRIMARY KEY, secret text UNIQUE NOT NULL CHECK (secret ~ '^[a-f0-9]{64}$')) ON COMMIT DROP;
INSERT INTO role_credentials VALUES
 ('auth', :'auth_password'),
 ('billing', :'billing_password'),
 ('operations', :'operations_password'),
 ('notifications', :'notifications_password'),
 ('realtime', :'realtime_password');

DO $$
DECLARE service_name text;
BEGIN
 IF current_database() <> 'hm_micro_lab' OR current_user <> 'hm_fixture' THEN
  RAISE EXCEPTION 'Destino de roles de fixture no válido';
 END IF;
 FOREACH service_name IN ARRAY ARRAY['auth','billing','operations','notifications','realtime'] LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hm_'||service_name) THEN
   EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS PASSWORD %L',
      'hm_'||service_name, (SELECT c.secret FROM role_credentials c WHERE c.domain=service_name));
  END IF;
 END LOOP;
END;
$$;
ALTER ROLE hm_auth IN DATABASE hm_micro_lab SET search_path=hm_reporting,public;
ALTER ROLE hm_billing IN DATABASE hm_micro_lab SET search_path=hm_identity,public;
ALTER ROLE hm_operations IN DATABASE hm_micro_lab SET search_path=hm_identity,public;
ALTER ROLE hm_notifications IN DATABASE hm_micro_lab SET search_path=hm_identity,hm_projection,public;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
COMMIT;
