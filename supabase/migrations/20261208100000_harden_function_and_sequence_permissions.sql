-- Harden EXECUTE permissions on public functions and the patient code sequence.
--
-- Goal: a fresh replay of the baseline followed by this migration yields the same
-- access as the live database, independent of default privileges.
--
-- Only ACLs change. No function bodies, triggers, policies, tables, data or
-- default privileges are touched.
--
-- Intended access (postgres, the owner, always keeps access):
--   RLS helpers      is_owner(), is_owner_or_manager(), is_assigned_to_patient(uuid)
--                    -> authenticated only. RLS policies evaluate them as the querying role.
--   Trigger funcs    restrict_employee_appointment_updates(), restrict_employee_task_updates()
--                    -> nobody besides the owner. PostgreSQL does not check EXECUTE when a trigger fires.
--   Application RPCs next_patient_code(), register_patient(...), update_patient(...)
--                    -> authenticated only.
--   Sequence         patient_code_seq -> owner only (advanced via next_patient_code()).
--
-- Idempotent: REVOKE/GRANT can be re-run safely; the assertions only read.

BEGIN;

-- ---------------------------------------------------------------------------
-- A. RLS helper functions: authenticated only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.is_owner()                   FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_owner_or_manager()        FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_assigned_to_patient(uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.is_owner()                   TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_owner_or_manager()        TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_assigned_to_patient(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- B. Trigger functions: no direct EXECUTE for any non-owner role
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.restrict_employee_appointment_updates() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.restrict_employee_task_updates()        FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- C. Application RPC functions: authenticated only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.next_patient_code() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_patient(text, text, date, text, text, date, text, uuid[], uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.update_patient(uuid, jsonb, uuid[])
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.next_patient_code() TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_patient(text, text, date, text, text, date, text, uuid[], uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_patient(uuid, jsonb, uuid[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- D. Sequence: owner only
-- ---------------------------------------------------------------------------
REVOKE ALL ON SEQUENCE public.patient_code_seq FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Verification: raise (and roll back the whole migration) if the result is wrong.
-- Checks both explicit PUBLIC ACL entries and effective per-role privileges.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn        regprocedure;
  v_role      text;
  v_seq       regclass := 'public.patient_code_seq'::regclass;
  v_auth_only regprocedure[] := ARRAY[
    'public.is_owner()'::regprocedure,
    'public.is_owner_or_manager()'::regprocedure,
    'public.is_assigned_to_patient(uuid)'::regprocedure,
    'public.next_patient_code()'::regprocedure,
    'public.register_patient(text,text,date,text,text,date,text,uuid[],uuid)'::regprocedure,
    'public.update_patient(uuid,jsonb,uuid[])'::regprocedure
  ];
  v_nobody    regprocedure[] := ARRAY[
    'public.restrict_employee_appointment_updates()'::regprocedure,
    'public.restrict_employee_task_updates()'::regprocedure
  ];
BEGIN
  -- No function may keep an explicit PUBLIC EXECUTE entry. A NULL proacl means
  -- the default ACL, which includes PUBLIC, so it is expanded with acldefault().
  IF EXISTS (
    SELECT 1
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = ANY (v_auth_only || v_nobody)
       AND a.grantee = 0
       AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC still has EXECUTE on a hardened function';
  END IF;

  -- authenticated only
  FOREACH v_fn IN ARRAY v_auth_only LOOP
    IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be executable by authenticated', v_fn;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'service_role'] LOOP
      IF has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% must not be executable by %', v_fn, v_role;
      END IF;
    END LOOP;
  END LOOP;

  -- nobody besides the owner
  FOREACH v_fn IN ARRAY v_nobody LOOP
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% must not be executable by %', v_fn, v_role;
      END IF;
    END LOOP;
  END LOOP;

  -- Owner keeps access to every function.
  FOREACH v_fn IN ARRAY v_auth_only || v_nobody LOOP
    IF NOT has_function_privilege('postgres', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'owner postgres lost EXECUTE on %', v_fn;
    END IF;
  END LOOP;

  -- Sequence: owner only. A NULL relacl is the owner-only default, so no entry
  -- may exist for any grantee other than the owner.
  IF EXISTS (
    SELECT 1
      FROM pg_class c
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('s', c.relowner))) a
     WHERE c.oid = v_seq
       AND a.grantee <> c.relowner
  ) THEN
    RAISE EXCEPTION 'patient_code_seq has an ACL entry for a role other than its owner';
  END IF;

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_sequence_privilege(v_role, v_seq, 'USAGE')
       OR has_sequence_privilege(v_role, v_seq, 'SELECT')
       OR has_sequence_privilege(v_role, v_seq, 'UPDATE') THEN
      RAISE EXCEPTION 'patient_code_seq must not be accessible to %', v_role;
    END IF;
  END LOOP;

  IF NOT has_sequence_privilege('postgres', v_seq, 'USAGE') THEN
    RAISE EXCEPTION 'owner postgres lost USAGE on patient_code_seq';
  END IF;
END;
$$;

-- Permission changes are read from the catalog at call time, so PostgREST's
-- schema cache does not need a reload. Intentionally no NOTIFY pgrst.

COMMIT;
