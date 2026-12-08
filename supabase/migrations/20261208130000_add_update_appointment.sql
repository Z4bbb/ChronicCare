-- Appointment updates: public.update_appointment(...), plus database-level enforcement for every update path.
--
-- 1. public.update_appointment(p_appointment_id, p_patch)  [SECURITY INVOKER, new]
--      Validates and applies a partial change (JSON patch). Writes NO activity log itself.
--      Owners/managers: any of status, appointment_type, appointment_date, assigned_employee_id, notes.
--      Employees: only status and notes.
--
-- 2. public.restrict_employee_appointment_updates()  [existing BEFORE UPDATE trigger function, tightened]
--      Keeps its protected-field check unchanged and adds, for signed-in employees (direct table updates included):
--        * the patient must be assigned to them;
--        * status/notes can only change while the appointment is 'scheduled';
--        * status can only become 'completed' or 'missed';
--        * 'missed' only once the appointment time has passed.
--      Calls without a user (auth.uid() IS NULL, e.g. service_role automation) keep the old behaviour:
--      only the protected-field check applies.
--      Owners and managers are unaffected.
--
-- 3. public.log_appointment_changes()  [new AFTER UPDATE trigger function]
--      Writes exactly ONE activity log row per effective change, for every update path (RPC, direct API,
--      automation), so logging cannot be bypassed. No row when nothing meaningful changed.
--        status changed         -> appointment_completed | appointment_missed | appointment_cancelled | appointment_reopened
--        else date changed      -> appointment_rescheduled
--        else other fields      -> appointment_updated
--      Other fields changed in the same update are listed by name in the description (patient code only,
--      no names and no note text).
--
-- RLS policies are not changed. The two trigger functions keep no EXECUTE for any non-owner role
-- (PostgreSQL does not check EXECUTE when a trigger fires).
--
-- RPC rules (the database trigger rules above apply on top):
--   * Changing the date requires the resulting status to be 'scheduled' and the new time to be in the future.
--   * Reopening (closed -> 'scheduled') requires a future appointment time.
--   * 'missed' is only allowed once the appointment time has passed.
--   * A call that changes nothing returns the row unchanged: no UPDATE, no log.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. update_appointment RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_appointment(
    p_appointment_id uuid,
    p_patch          jsonb
) RETURNS public.appointments
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
DECLARE
    v_uid          uuid := auth.uid();
    v_role         text;
    v_manager      boolean;
    v_key          text;
    v_appt         public.appointments;
    v_updated      public.appointments;

    v_new_status   text;
    v_new_type     text;
    v_new_date     timestamptz;
    v_new_employee uuid;
    v_new_notes    text;

    v_status_changed boolean;
    v_date_changed   boolean;
    v_other_changed  boolean;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
    END IF;

    SELECT p.role INTO v_role
      FROM public.profiles AS p
     WHERE p.id = v_uid AND p.is_active = TRUE;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active account is required' USING ERRCODE = '42501';
    END IF;
    v_manager := v_role IN ('owner', 'manager');

    IF p_appointment_id IS NULL THEN
        RAISE EXCEPTION 'Appointment is required' USING ERRCODE = '22023';
    END IF;
    IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
        RAISE EXCEPTION 'Changes must be a JSON object' USING ERRCODE = '22023';
    END IF;

    FOR v_key IN SELECT pg_catalog.jsonb_object_keys(p_patch) LOOP
        IF v_key NOT IN ('status', 'appointment_type', 'appointment_date', 'assigned_employee_id', 'notes') THEN
            RAISE EXCEPTION 'Unknown appointment field' USING ERRCODE = '22023';
        END IF;
        IF NOT v_manager AND v_key NOT IN ('status', 'notes') THEN
            RAISE EXCEPTION 'Employees can only update the status and notes of an appointment'
                USING ERRCODE = '42501';
        END IF;
    END LOOP;

    -- RLS limits what an employee can lock or see here.
    SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_manager THEN
        -- Also enforced by the trigger; checked here first so the message is clear.
        IF NOT public.is_assigned_to_patient(v_appt.patient_id) THEN
            RAISE EXCEPTION 'You can only update appointments for patients assigned to you'
                USING ERRCODE = '42501';
        END IF;
        IF v_appt.status <> 'scheduled' THEN
            RAISE EXCEPTION 'Only managers can change an appointment that is no longer scheduled'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    v_new_status   := v_appt.status;
    v_new_type     := v_appt.appointment_type;
    v_new_date     := v_appt.appointment_date;
    v_new_employee := v_appt.assigned_employee_id;
    v_new_notes    := v_appt.notes;

    IF p_patch ? 'status' THEN
        IF pg_catalog.jsonb_typeof(p_patch -> 'status') <> 'string'
           OR (p_patch ->> 'status') NOT IN ('scheduled', 'completed', 'missed', 'cancelled') THEN
            RAISE EXCEPTION 'Invalid appointment status' USING ERRCODE = '22023';
        END IF;
        v_new_status := p_patch ->> 'status';
    END IF;

    IF p_patch ? 'appointment_type' THEN
        IF pg_catalog.jsonb_typeof(p_patch -> 'appointment_type') <> 'string' THEN
            RAISE EXCEPTION 'Appointment type is required' USING ERRCODE = '22023';
        END IF;
        v_new_type := NULLIF(pg_catalog.btrim(p_patch ->> 'appointment_type'), '');
        IF v_new_type IS NULL THEN
            RAISE EXCEPTION 'Appointment type is required' USING ERRCODE = '22023';
        END IF;
        IF pg_catalog.char_length(v_new_type) > 100 THEN
            RAISE EXCEPTION 'Appointment type is too long' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF p_patch ? 'appointment_date' THEN
        IF pg_catalog.jsonb_typeof(p_patch -> 'appointment_date') <> 'string' THEN
            RAISE EXCEPTION 'Appointment date and time are required' USING ERRCODE = '22023';
        END IF;
        v_new_date := (p_patch ->> 'appointment_date')::timestamptz; -- invalid text raises 22007/22008
    END IF;

    IF p_patch ? 'assigned_employee_id' THEN
        IF pg_catalog.jsonb_typeof(p_patch -> 'assigned_employee_id') = 'null' THEN
            v_new_employee := NULL;
        ELSIF pg_catalog.jsonb_typeof(p_patch -> 'assigned_employee_id') = 'string' THEN
            v_new_employee := (p_patch ->> 'assigned_employee_id')::uuid;
        ELSE
            RAISE EXCEPTION 'Selected employee is not an active employee' USING ERRCODE = '22023';
        END IF;
        -- An unchanged (possibly since-deactivated) employee stays allowed; a new one must be active.
        IF v_new_employee IS NOT NULL AND v_new_employee IS DISTINCT FROM v_appt.assigned_employee_id
           AND NOT EXISTS (
               SELECT 1 FROM public.profiles AS p
               WHERE p.id = v_new_employee AND p.role = 'employee' AND p.is_active = TRUE
           ) THEN
            RAISE EXCEPTION 'Selected employee is not an active employee' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF p_patch ? 'notes' THEN
        IF pg_catalog.jsonb_typeof(p_patch -> 'notes') = 'null' THEN
            v_new_notes := NULL;
        ELSIF pg_catalog.jsonb_typeof(p_patch -> 'notes') = 'string' THEN
            v_new_notes := NULLIF(pg_catalog.btrim(p_patch ->> 'notes'), '');
        ELSE
            RAISE EXCEPTION 'Notes must be text' USING ERRCODE = '22023';
        END IF;
        IF v_new_notes IS NOT NULL AND pg_catalog.char_length(v_new_notes) > 2000 THEN
            RAISE EXCEPTION 'Notes are too long' USING ERRCODE = '22023';
        END IF;
    END IF;

    v_status_changed := v_new_status IS DISTINCT FROM v_appt.status;
    v_date_changed   := v_new_date   IS DISTINCT FROM v_appt.appointment_date;
    v_other_changed  := v_new_type     IS DISTINCT FROM v_appt.appointment_type
                     OR v_new_employee IS DISTINCT FROM v_appt.assigned_employee_id
                     OR v_new_notes    IS DISTINCT FROM v_appt.notes;

    -- Nothing changed: no update, therefore no log.
    IF NOT v_status_changed AND NOT v_date_changed AND NOT v_other_changed THEN
        RETURN v_appt;
    END IF;

    IF NOT v_manager AND v_status_changed AND v_new_status NOT IN ('completed', 'missed') THEN
        RAISE EXCEPTION 'Employees can only mark an appointment completed or missed' USING ERRCODE = '42501';
    END IF;

    IF v_date_changed THEN
        IF v_new_status <> 'scheduled' THEN
            RAISE EXCEPTION 'Only scheduled appointments can be rescheduled' USING ERRCODE = '22023';
        END IF;
        IF v_new_date <= pg_catalog.now() THEN
            RAISE EXCEPTION 'Appointment time must be in the future' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF v_status_changed AND v_new_status = 'scheduled' AND v_new_date <= pg_catalog.now() THEN
        RAISE EXCEPTION 'Choose a new future time to reopen this appointment' USING ERRCODE = '22023';
    END IF;

    IF v_status_changed AND v_new_status = 'missed' AND v_new_date > pg_catalog.now() THEN
        RAISE EXCEPTION 'An appointment can only be marked missed after its time' USING ERRCODE = '22023';
    END IF;

    -- The AFTER UPDATE trigger log_appointment_changes() writes the activity log for this update.
    UPDATE public.appointments
       SET status               = v_new_status,
           appointment_type     = v_new_type,
           appointment_date     = v_new_date,
           assigned_employee_id = v_new_employee,
           notes                = v_new_notes,
           updated_at           = pg_catalog.now()
     WHERE id = p_appointment_id
    RETURNING * INTO v_updated;

    RETURN v_updated;
END;
$$;

-- Pushes run as a temporary login role; make the owner explicit.
ALTER FUNCTION public.update_appointment(uuid, jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.update_appointment(uuid, jsonb)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_appointment(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tighten the existing employee restriction trigger function (same name and signature,
--    so the existing trigger keeps using it). The first block is the original check, unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restrict_employee_appointment_updates() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = (SELECT auth.uid())
          AND role IN ('owner', 'manager')
          AND is_active = TRUE
    ) THEN
        RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.assigned_employee_id IS DISTINCT FROM OLD.assigned_employee_id
       OR NEW.appointment_date IS DISTINCT FROM OLD.appointment_date
       OR NEW.appointment_type IS DISTINCT FROM OLD.appointment_type
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'Employees cannot modify management-controlled appointment fields';
    END IF;

    -- Signed-in employees only. Calls without a user (auth.uid() IS NULL, e.g. service_role
    -- automation) keep the previous behaviour, which is the check above.
    IF (SELECT auth.uid()) IS NOT NULL
       AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.notes IS DISTINCT FROM OLD.notes) THEN
        IF NOT public.is_assigned_to_patient(OLD.patient_id) THEN
            RAISE EXCEPTION 'You can only update appointments for patients assigned to you'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status <> 'scheduled' THEN
            RAISE EXCEPTION 'Only managers can change an appointment that is no longer scheduled'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status THEN
            IF NEW.status NOT IN ('completed', 'missed') THEN
                RAISE EXCEPTION 'Employees can only mark an appointment completed or missed'
                    USING ERRCODE = '42501';
            END IF;
            IF NEW.status = 'missed' AND OLD.appointment_date > pg_catalog.now() THEN
                RAISE EXCEPTION 'An appointment can only be marked missed after its time'
                    USING ERRCODE = '22023';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.restrict_employee_appointment_updates() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.restrict_employee_appointment_updates()
    FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Activity logging for every appointment update path
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_appointment_changes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
DECLARE
    v_status_changed boolean := NEW.status IS DISTINCT FROM OLD.status;
    v_date_changed   boolean := NEW.appointment_date IS DISTINCT FROM OLD.appointment_date;
    v_other_fields   text[]  := ARRAY[]::text[];
    v_code           text;
    v_when           text;
    v_extra          text    := '';
    v_log_type       text;
    v_description    text;
BEGIN
    IF NEW.appointment_type IS DISTINCT FROM OLD.appointment_type THEN
        v_other_fields := v_other_fields || 'appointment type'::text;
    END IF;
    IF NEW.assigned_employee_id IS DISTINCT FROM OLD.assigned_employee_id THEN
        v_other_fields := v_other_fields || 'assigned employee'::text;
    END IF;
    IF NEW.notes IS DISTINCT FROM OLD.notes THEN
        v_other_fields := v_other_fields || 'notes'::text;
    END IF;

    -- Nothing meaningful changed (for example only updated_at): no log.
    IF NOT v_status_changed AND NOT v_date_changed AND pg_catalog.cardinality(v_other_fields) = 0 THEN
        RETURN NULL;
    END IF;

    SELECT p.patient_code INTO v_code FROM public.patients AS p WHERE p.id = NEW.patient_id;
    v_code := COALESCE(v_code, 'unknown');
    v_when := pg_catalog.to_char(NEW.appointment_date AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM');
    IF pg_catalog.cardinality(v_other_fields) > 0 THEN
        v_extra := ' (also updated: ' || pg_catalog.array_to_string(v_other_fields, ', ') || ')';
    END IF;

    IF v_status_changed THEN
        v_log_type := CASE NEW.status
            WHEN 'completed' THEN 'appointment_completed'
            WHEN 'missed'    THEN 'appointment_missed'
            WHEN 'cancelled' THEN 'appointment_cancelled'
            ELSE                  'appointment_reopened'
        END;
        v_description := CASE NEW.status
            WHEN 'completed' THEN 'Marked ' || NEW.appointment_type || ' appointment as completed for patient ' || v_code
            WHEN 'missed'    THEN 'Marked ' || NEW.appointment_type || ' appointment as missed for patient ' || v_code
            WHEN 'cancelled' THEN 'Cancelled ' || NEW.appointment_type || ' appointment for patient ' || v_code
            ELSE                  'Reopened ' || NEW.appointment_type || ' appointment for patient ' || v_code || ' on ' || v_when
        END || v_extra;
    ELSIF v_date_changed THEN
        v_log_type := 'appointment_rescheduled';
        v_description := 'Rescheduled ' || NEW.appointment_type || ' appointment for patient ' || v_code
            || ' to ' || v_when || v_extra;
    ELSE
        v_log_type := 'appointment_updated';
        v_description := 'Updated ' || NEW.appointment_type || ' appointment for patient ' || v_code
            || ' (' || pg_catalog.array_to_string(v_other_fields, ', ') || ')';
    END IF;

    -- Runs as the caller: the activity_logs insert policy applies (managers any patient;
    -- employees only patients assigned to them, which the BEFORE trigger already required).
    INSERT INTO public.activity_logs (patient_id, performed_by, activity_type, description)
    VALUES (NEW.patient_id, (SELECT auth.uid()), v_log_type, v_description);

    RETURN NULL;
END;
$$;

ALTER FUNCTION public.log_appointment_changes() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.log_appointment_changes() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER log_appointment_changes_after_update
    AFTER UPDATE ON public.appointments
    FOR EACH ROW EXECUTE FUNCTION public.log_appointment_changes();

-- ---------------------------------------------------------------------------
-- Verification: raise (and roll back the whole migration) if the result is wrong.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_fn      regprocedure := 'public.update_appointment(uuid,jsonb)'::regprocedure;
    v_trigger regprocedure[] := ARRAY[
        'public.restrict_employee_appointment_updates()'::regprocedure,
        'public.log_appointment_changes()'::regprocedure
    ];
    v_t       regprocedure;
    v_role    text;
BEGIN
    -- update_appointment: authenticated only, invoker, owned by postgres, empty search_path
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

    -- trigger functions: no EXECUTE for anyone but the owner, invoker, owned by postgres, empty search_path
    FOREACH v_t IN ARRAY v_trigger LOOP
        IF EXISTS (
            SELECT 1 FROM pg_proc p
            CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = v_t AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
        ) THEN
            RAISE EXCEPTION 'PUBLIC still has EXECUTE on %', v_t;
        END IF;
        FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF has_function_privilege(v_role, v_t, 'EXECUTE') THEN
                RAISE EXCEPTION '% must not be executable by %', v_t, v_role;
            END IF;
        END LOOP;
        IF NOT has_function_privilege('postgres', v_t, 'EXECUTE') THEN
            RAISE EXCEPTION 'owner postgres lost EXECUTE on %', v_t;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_t AND prosecdef) THEN
            RAISE EXCEPTION '% must be SECURITY INVOKER', v_t;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_t AND proowner = 'postgres'::regrole) THEN
            RAISE EXCEPTION '% must be owned by postgres', v_t;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_t AND proconfig @> ARRAY['search_path=""']) THEN
            RAISE EXCEPTION '% must set search_path to empty', v_t;
        END IF;
    END LOOP;

    -- both triggers are attached to appointments with the expected timing
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.appointments'::regclass
          AND tgname = 'enforce_employee_appointment_update_fields'
          AND tgfoid = 'public.restrict_employee_appointment_updates()'::regprocedure
          AND NOT tgisinternal
          AND (tgtype & 2) = 2   -- BEFORE
          AND (tgtype & 16) = 16 -- UPDATE
    ) THEN
        RAISE EXCEPTION 'enforce_employee_appointment_update_fields trigger is missing or changed';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.appointments'::regclass
          AND tgname = 'log_appointment_changes_after_update'
          AND tgfoid = 'public.log_appointment_changes()'::regprocedure
          AND NOT tgisinternal
          AND (tgtype & 2) = 0   -- AFTER
          AND (tgtype & 16) = 16 -- UPDATE
    ) THEN
        RAISE EXCEPTION 'log_appointment_changes_after_update trigger is missing';
    END IF;
END;
$$;

-- New function: PostgREST's schema cache must refresh so the RPC becomes callable.
NOTIFY pgrst, 'reload schema';

COMMIT;
