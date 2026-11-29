BEGIN;
SET LOCAL lock_timeout = '2s';

ALTER TABLE public.usuarios
    ADD COLUMN IF NOT EXISTS codigo_admin_hash bytea
    CHECK (codigo_admin_hash IS NULL OR (rol = 'admin' AND octet_length(codigo_admin_hash) = 32));

CREATE UNIQUE INDEX IF NOT EXISTS usuarios_codigo_admin_unico
    ON public.usuarios(codigo_admin_hash) WHERE codigo_admin_hash IS NOT NULL;

ALTER TABLE public.desafios_2fa ADD COLUMN IF NOT EXISTS ambito_admin boolean NOT NULL DEFAULT false;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hidro_app_permisos_120') THEN
        GRANT SELECT (codigo_admin_hash) ON public.usuarios TO hidro_app_permisos_120;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hm_auth') THEN
        GRANT SELECT (codigo_admin_hash) ON public.usuarios TO hm_auth;
    END IF;
END $$;
COMMIT;
