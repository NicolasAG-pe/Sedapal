BEGIN;
SET LOCAL lock_timeout = '2s';

ALTER TABLE public.padron_suministros
    ADD COLUMN IF NOT EXISTS correo_autogestionado boolean NOT NULL DEFAULT false;

COMMIT;
