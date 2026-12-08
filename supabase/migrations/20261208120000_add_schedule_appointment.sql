-- Add public.schedule_appointment(...): create an appointment and log it atomically.
--
-- Rules enforced here (the frontend validates the same things for fast feedback, but this is authoritative):
--   * Caller must be an authenticated, active owner or manager.
--   * The patient must exist and have status 'active'.
--   * The employee is optional; when given it must be an active profile with role 'employee'.
--   * The appointment type is trimmed and required (max 100 characters).
--   * The appointment time must be in the future.
--   * Notes are trimmed (max 2000 characters); empty notes are stored as NULL.
--   * The new appointment always has status 'scheduled'.
--   * One 'appointment_scheduled' activity log entry is written by the same call.
--
-- SECURITY INVOKER: existing RLS applies. Managers pass the "Managers can manage appointments"
-- policy and the activity_logs insert policy (performed_by = auth.uid() and is_owner_or_manager()),
-- so no policy changes are needed.
--
-- Overlapping appointments are intentionally not blocked: the table has no duration.

BEGIN;

CREATE OR REPLACE FUNCTION public.schedule_appointment(
    p_patient_id       uuid,
    p_appointment_type text,
    p_appointment_date timestamptz,
    p_employee_id      uuid DEFAULT NULL,
    p_notes            text DEFAULT NULL
) RETURNS public.appointments
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
DECLARE
    v_uid         uuid := auth.uid();
    v_patient     public.patients;
    v_type        text := NULLIF(pg_catalog.btrim(p_appointment_type), '');
    v_notes       text := NULLIF(pg_catalog.btrim(p_notes), '');
    v_appointment public.appointments;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.profiles AS p
        WHERE p.id = v_uid AND p.is_active = TRUE AND p.role IN ('owner', 'manager')
    ) THEN
        RAISE EXCEPTION 'Only active owners and managers can schedule appointments'
            USING ERRCODE = '42501';
    END IF;

    IF p_patient_id IS NULL THEN
        RAISE EXCEPTION 'Patient is required' USING ERRCODE = '22023';
    END IF;

    IF v_type IS NULL THEN
        RAISE EXCEPTION 'Appointment type is required' USING ERRCODE = '22023';
    END IF;
    IF pg_catalog.char_length(v_type) > 100 THEN
        RAISE EXCEPTION 'Appointment type is too long' USING ERRCODE = '22023';
    END IF;

    IF p_appointment_date IS NULL THEN
        RAISE EXCEPTION 'Appointment date and time are required' USING ERRCODE = '22023';
    END IF;
    IF p_appointment_date <= pg_catalog.now() THEN
        RAISE EXCEPTION 'Appointment time must be in the future' USING ERRCODE = '22023';
    END IF;

    IF v_notes IS NOT NULL AND pg_catalog.char_length(v_notes) > 2000 THEN
        RAISE EXCEPTION 'Notes are too long' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Patient not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_patient.status <> 'active' THEN
        RAISE EXCEPTION 'Appointments can only be scheduled for active patients' USING ERRCODE = '22023';
    END IF;

    IF p_employee_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.profiles AS p
        WHERE p.id = p_employee_id AND p.role = 'employee' AND p.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Selected employee is not an active employee' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.appointments (
        patient_id, assigned_employee_id, appointment_date, appointment_type,
        status, notes, created_at, updated_at
    )
    VALUES (
        p_patient_id, p_employee_id, p_appointment_date, v_type,
        'scheduled', v_notes, pg_catalog.now(), pg_catalog.now()
    )
    RETURNING * INTO v_appointment;

    -- Patient code and type only: no names or contact details in the log.
    INSERT INTO public.activity_logs (patient_id, performed_by, activity_type, description)
    VALUES (
        p_patient_id,
        v_uid,
        'appointment_scheduled',
        'Scheduled ' || v_type || ' appointment for patient ' || v_patient.patient_code
            || ' on ' || pg_catalog.to_char(p_appointment_date AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM')
    );

    RETURN v_appointment;
END;
$$;

-- Pushes run as a temporary login role; make the owner explicit.
ALTER FUNCTION public.schedule_appointment(uuid, text, timestamptz, uuid, text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.schedule_appointment(uuid, text, timestamptz, uuid, text)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schedule_appointment(uuid, text, timestamptz, uuid, text) TO authenticated;

-- Verification: raise (and roll back the whole migration) if the result is wrong.
DO $$
DECLARE
    v_fn   regprocedure := 'public.schedule_appointment(uuid,text,timestamptz,uuid,text)'::regprocedure;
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
END;
$$;

-- New function: PostgREST's schema cache must refresh so the RPC becomes callable.
NOTIFY pgrst, 'reload schema';

COMMIT;
