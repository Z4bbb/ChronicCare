-- Add public.reassign_patient_coordinator(p_patient_id, p_employee_id).
--
-- Behaviour (one atomic call, SECURITY INVOKER so existing RLS still applies):
--   * p_employee_id given, no active coordinator   -> assign   (activity: coordinator_assigned)
--   * p_employee_id given, different coordinator   -> reassign (activity: coordinator_reassigned);
--                                                    the old row becomes 'transferred' with ended_at set
--   * p_employee_id given, same active coordinator -> no-op: returns the current row, writes nothing
--   * p_employee_id NULL, active coordinator       -> remove   (activity: coordinator_removed);
--                                                    the old row becomes 'completed' with ended_at set
--   * p_employee_id NULL, no active coordinator    -> no-op: returns NULL
-- Previous assignments are preserved as history. The unique partial index
-- idx_one_active_coordinator_per_patient remains the last line of defence.
--
-- Access: active owners and managers only (checked in the function). EXECUTE is
-- granted to authenticated only.

BEGIN;

CREATE OR REPLACE FUNCTION public.reassign_patient_coordinator(
    p_patient_id  uuid,
    p_employee_id uuid DEFAULT NULL
) RETURNS public.patient_assignments
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
DECLARE
    v_uid     uuid := auth.uid();
    v_patient public.patients;
    v_current public.patient_assignments;
    v_had     boolean;
    v_new     public.patient_assignments;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.profiles AS p
        WHERE p.id = v_uid AND p.is_active = TRUE AND p.role IN ('owner', 'manager')
    ) THEN
        RAISE EXCEPTION 'Only active owners and managers can change care coordinators'
            USING ERRCODE = '42501';
    END IF;

    IF p_patient_id IS NULL THEN
        RAISE EXCEPTION 'Patient is required' USING ERRCODE = '22023';
    END IF;

    -- Serialises concurrent changes for the same patient.
    SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Patient not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_employee_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.profiles AS p
        WHERE p.id = p_employee_id AND p.role = 'employee' AND p.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Selected care coordinator is not an active employee'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_current
      FROM public.patient_assignments
     WHERE patient_id = p_patient_id AND status = 'active' AND ended_at IS NULL
     FOR UPDATE;
    v_had := FOUND;

    -- Removal (no replacement)
    IF p_employee_id IS NULL THEN
        IF NOT v_had THEN
            RETURN NULL;
        END IF;

        UPDATE public.patient_assignments
           SET status = 'completed', ended_at = now()
         WHERE id = v_current.id
        RETURNING * INTO v_current;

        INSERT INTO public.activity_logs (patient_id, performed_by, activity_type, description)
        VALUES (p_patient_id, v_uid, 'coordinator_removed',
                'Removed the care coordinator from patient ' || v_patient.patient_code);

        RETURN v_current;
    END IF;

    -- Already the active coordinator: nothing to change.
    IF v_had AND v_current.employee_id = p_employee_id THEN
        RETURN v_current;
    END IF;

    IF v_had THEN
        UPDATE public.patient_assignments
           SET status = 'transferred', ended_at = now()
         WHERE id = v_current.id;
    END IF;

    INSERT INTO public.patient_assignments (patient_id, employee_id, assigned_by, status)
    VALUES (p_patient_id, p_employee_id, v_uid, 'active')
    RETURNING * INTO v_new;

    INSERT INTO public.activity_logs (patient_id, performed_by, activity_type, description)
    VALUES (p_patient_id, v_uid,
            CASE WHEN v_had THEN 'coordinator_reassigned' ELSE 'coordinator_assigned' END,
            CASE WHEN v_had THEN 'Reassigned the care coordinator for patient '
                 ELSE 'Assigned a care coordinator to patient ' END || v_patient.patient_code);

    RETURN v_new;
END;
$$;

-- Pushes run as a temporary login role; make the owner explicit.
ALTER FUNCTION public.reassign_patient_coordinator(uuid, uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.reassign_patient_coordinator(uuid, uuid)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reassign_patient_coordinator(uuid, uuid) TO authenticated;

-- Verification: raise (and roll back the whole migration) if the result is wrong.
DO $$
DECLARE
    v_fn   regprocedure := 'public.reassign_patient_coordinator(uuid,uuid)'::regprocedure;
    v_role text;
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.oid = v_fn AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) THEN
        RAISE EXCEPTION 'PUBLIC still has EXECUTE on %', v_fn;
    END IF;

    IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% must be executable by authenticated', v_fn;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'service_role'] LOOP
        IF has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
            RAISE EXCEPTION '% must not be executable by %', v_fn, v_role;
        END IF;
    END LOOP;
    IF NOT has_function_privilege('postgres', v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION 'owner postgres lost EXECUTE on %', v_fn;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND prosecdef) THEN
        RAISE EXCEPTION '% must be SECURITY INVOKER', v_fn;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND proowner = 'postgres'::regrole) THEN
        RAISE EXCEPTION '% must be owned by postgres', v_fn;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND proconfig @> ARRAY['search_path=""']) THEN
        RAISE EXCEPTION '% must set search_path to empty', v_fn;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND indexname = 'idx_one_active_coordinator_per_patient'
    ) THEN
        RAISE EXCEPTION 'idx_one_active_coordinator_per_patient is missing';
    END IF;
END;
$$;

-- New function: PostgREST's schema cache must refresh so the RPC becomes callable.
NOTIFY pgrst, 'reload schema';

COMMIT;
