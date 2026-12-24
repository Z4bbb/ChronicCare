-- Deactivated users lose their last read access: assigned patients, those patients' conditions, and their
-- own notifications.
--
-- Why: 20261209120000_add_employee_management.sql made seven employee-facing policies require an active
-- account, but three were left out. "Employees can view assigned patients" (patients) and "Users can view
-- authorized patient conditions" (patient_conditions) rely on is_assigned_to_patient(), which only looked at
-- the assignment, and the two notification policies only compared the recipient. A deactivated employee
-- cannot use the app, but could still read these rows through the API.
--
-- Changes
--   1. is_assigned_to_patient(uuid) also requires the caller's profile to be active. Same name, signature,
--      owner and grants, so every policy and trigger that uses it is covered.
--   2. Both notification policies also require is_active_user().
-- Active users are unaffected. Nothing is deleted or reassigned; reactivating restores access.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_assigned_to_patient(target_patient_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.patient_assignments AS a
        JOIN public.profiles AS p ON p.id = a.employee_id AND p.is_active = TRUE
        WHERE a.patient_id = target_patient_id
          AND a.employee_id = (SELECT auth.uid())
          AND a.status = 'active'
          AND (a.ended_at IS NULL OR a.ended_at > now())
    );
$$;

ALTER POLICY "Users can view their own notifications" ON public.notifications
    USING (recipient_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()));

ALTER POLICY "Users can mark their own notifications as read" ON public.notifications
    USING (recipient_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    WITH CHECK (recipient_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()));

-- Verification: raise (and roll back everything) if the result is wrong.
DO $$
DECLARE
    v_fn regprocedure := 'public.is_assigned_to_patient(uuid)'::regprocedure;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND prosecdef AND proowner = 'postgres'::regrole
                   AND proconfig @> ARRAY['search_path=""'] AND prosrc LIKE '%is_active%') THEN
        RAISE EXCEPTION '% must be SECURITY DEFINER, owned by postgres, with an empty search_path, and check is_active', v_fn;
    END IF;
    IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION 'execute privileges on % changed', v_fn;
    END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications'
        AND qual LIKE '%is_active_user%') <> 2 THEN
        RAISE EXCEPTION 'both notification policies must require an active user';
    END IF;
END;
$$;

COMMIT;
