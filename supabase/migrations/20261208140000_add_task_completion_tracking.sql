-- Task completion tracking: one BEFORE UPDATE trigger on public.tasks.
--
-- Why: the existing schema lets managers (RLS FOR ALL) and assigned employees (RLS UPDATE plus the
-- restrict_employee_task_updates() trigger, which only protects management-controlled fields) change a
-- task's status directly, but nothing sets completed_at or records the completion in the activity log.
--
-- public.track_task_changes()  [new, SECURITY INVOKER]
--   * every update: updated_at = now()
--   * status changes only (so no-op updates and edits that keep the status do nothing extra):
--       -> 'completed': completed_at = now() and ONE activity_logs row (task_completed)
--       -> anything else: completed_at = NULL (reopened or cancelled tasks are no longer completed)
--   * Runs in the same statement/transaction as the update, so the log is atomic with it and covers every
--     update path (UI, API, automation).
--   * The log is written as the caller, so the activity_logs insert policy applies. Employees may only log
--     against patients assigned to them; for a task linked to any other patient the log is still written,
--     but without the patient link (patient_id NULL), so completing the task is never blocked.
--     Calls without a user (service_role automation) log with no actor.
--
-- Trigger order: BEFORE triggers fire alphabetically. enforce_employee_task_update_fields (the existing
-- employee restriction) runs first on exactly what the client sent; this trigger runs after it.
--
-- Nothing else changes: no RLS policy, grant, table or existing function is modified. The trigger function
-- has no EXECUTE for any non-owner role (PostgreSQL does not check EXECUTE when a trigger fires).

BEGIN;

CREATE OR REPLACE FUNCTION public.track_task_changes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
AS $$
DECLARE
    v_uid        uuid := (SELECT auth.uid());
    v_patient_id uuid := NEW.patient_id;
    v_code       text;
    v_title      text;
BEGIN
    NEW.updated_at := pg_catalog.now();

    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    IF NEW.status <> 'completed' THEN
        NEW.completed_at := NULL;
        RETURN NEW;
    END IF;

    NEW.completed_at := pg_catalog.now();

    -- Keep the patient link only where the caller is allowed to log against that patient.
    IF v_patient_id IS NOT NULL AND v_uid IS NOT NULL
       AND NOT (public.is_owner_or_manager() OR public.is_assigned_to_patient(v_patient_id)) THEN
        v_patient_id := NULL;
    END IF;

    IF v_patient_id IS NOT NULL THEN
        SELECT p.patient_code INTO v_code FROM public.patients AS p WHERE p.id = v_patient_id;
    END IF;

    v_title := pg_catalog.left(NEW.title, 100);
    INSERT INTO public.activity_logs (patient_id, performed_by, activity_type, description)
    VALUES (
        v_patient_id,
        v_uid,
        'task_completed',
        'Completed task "' || v_title || '"' || COALESCE(' for patient ' || v_code, '')
    );

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.track_task_changes() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.track_task_changes() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER track_task_changes_before_update
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.track_task_changes();

-- ---------------------------------------------------------------------------
-- Verification: raise (and roll back the whole migration) if the result is wrong.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_fn   regprocedure := 'public.track_task_changes()'::regprocedure;
    v_role text;
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.oid = v_fn AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) THEN
        RAISE EXCEPTION 'PUBLIC still has EXECUTE on %', v_fn;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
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

    -- new trigger: BEFORE UPDATE, row level, on tasks
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.tasks'::regclass
          AND tgname = 'track_task_changes_before_update'
          AND tgfoid = v_fn
          AND NOT tgisinternal
          AND (tgtype & 1) = 1   -- row level
          AND (tgtype & 2) = 2   -- BEFORE
          AND (tgtype & 16) = 16 -- UPDATE
    ) THEN
        RAISE EXCEPTION 'track_task_changes_before_update trigger is missing or wrong';
    END IF;

    -- existing employee restriction trigger is untouched and still runs first
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.tasks'::regclass
          AND tgname = 'enforce_employee_task_update_fields'
          AND tgfoid = 'public.restrict_employee_task_updates()'::regprocedure
          AND NOT tgisinternal
          AND (tgtype & 2) = 2
          AND (tgtype & 16) = 16
    ) THEN
        RAISE EXCEPTION 'enforce_employee_task_update_fields trigger is missing or changed';
    END IF;
    IF 'enforce_employee_task_update_fields' > 'track_task_changes_before_update' THEN
        RAISE EXCEPTION 'trigger order changed: employee restriction must fire first';
    END IF;
END;
$$;

COMMIT;
