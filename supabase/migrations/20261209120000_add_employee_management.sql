-- Employee management: owner-only role and account-status changes, a workload summary, and closing two
-- authorization gaps that made those controls meaningless.
--
-- What the existing schema allowed (checked in the baseline migration):
--   * public.profiles had the policy "Owners can manage profiles" (FOR ALL) and authenticated held
--     INSERT/UPDATE/DELETE, so any owner could change or delete any profile with a plain API call,
--     including demoting or deactivating themselves or the last active owner, with no protection.
--   * is_owner() / is_owner_or_manager() require is_active, but the employee branches of the tasks,
--     appointments, patient_assignments and activity_logs policies only compared assigned_to /
--     assigned_employee_id / employee_id / performed_by with auth.uid(). A deactivated employee could still
--     sign in through the API and read or update their assigned records. The app only blocks them at the
--     login screen. Deactivation therefore did not actually remove access.
--
-- Changes
--   1. public.is_active_user(): same pattern as is_owner(); true for an active profile.
--   2. ALTER POLICY on the seven employee-facing policies so they also require is_active_user().
--      Only inactive users are affected; managers' and owners' access is unchanged.
--   3. profiles: drop "Owners can manage profiles" and revoke every write privilege from authenticated.
--      SELECT stays (the own-profile / managers-view-all policy is untouched). Profile changes now go
--      through update_employee_access() only. service_role keeps its privileges (server-side only).
--   4. public.update_employee_access(employee, role, is_active): SECURITY DEFINER, the only path for
--      changing a role or active status.
--        - the caller must be an active owner (re-checked in the database on every call);
--        - role must be owner / manager / employee; the target must exist;
--        - an owner cannot change their own role or deactivate themselves;
--        - the last active owner cannot be demoted or deactivated;
--        - every call takes one transaction-scoped advisory lock first, then locks the target row, then
--          evaluates the actor and the active-owner count. Concurrent changes run one at a time, so two
--          owners cannot demote each other at once and leave nobody, and the second call re-checks its
--          caller after the first has committed;
--        - repeating a change is a no-op (changed = false), not an error.
--      Existing patients, appointments and tasks are NOT reassigned or deleted by deactivation.
--   5. public.employee_workloads(uuid[]): SECURITY INVOKER summary for the directory and detail view, one
--      grouped call instead of several queries per employee. Row-level security applies to the caller, so
--      it only counts what the caller may see (managers and owners see everything).
--   6. An index for the appointment part of that summary (appointments had none on the assignee).
--
-- Not changed: login, notification and reminder functions, other tables, n8n.

BEGIN;

-- 1. Helper ----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_user() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.is_active = TRUE
    );
$$;

ALTER FUNCTION public.is_active_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

-- 2. Inactive users lose the employee-branch access ------------------------------------------------------
ALTER POLICY "Employees can update assigned appointments" ON public.appointments
    USING (assigned_employee_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    WITH CHECK (assigned_employee_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()));

ALTER POLICY "Users can view authorized appointments" ON public.appointments
    USING (
        (SELECT public.is_owner_or_manager())
        OR (assigned_employee_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    );

ALTER POLICY "Employees can update assigned tasks" ON public.tasks
    USING (assigned_to = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    WITH CHECK (assigned_to = (SELECT auth.uid()) AND (SELECT public.is_active_user()));

ALTER POLICY "Users can view relevant tasks" ON public.tasks
    USING (
        (SELECT public.is_owner_or_manager())
        OR (assigned_to = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    );

ALTER POLICY "Users can view relevant assignments" ON public.patient_assignments
    USING (
        (SELECT public.is_owner_or_manager())
        OR (employee_id = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
    );

ALTER POLICY "Users can record their own activities" ON public.activity_logs
    WITH CHECK (
        performed_by = (SELECT auth.uid())
        AND (SELECT public.is_active_user())
        AND (
            patient_id IS NULL
            OR (SELECT public.is_owner_or_manager())
            OR (SELECT public.is_assigned_to_patient(patient_id))
        )
    );

ALTER POLICY "Users can view authorized activity logs" ON public.activity_logs
    USING (
        (SELECT public.is_owner_or_manager())
        OR (
            performed_by = (SELECT auth.uid())
            AND (SELECT public.is_active_user())
            AND (patient_id IS NULL OR (SELECT public.is_assigned_to_patient(patient_id)))
        )
    );

-- 3. profiles can no longer be written by clients --------------------------------------------------------
DROP POLICY "Owners can manage profiles" ON public.profiles;
REVOKE ALL ON TABLE public.profiles FROM authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;

-- 4. The only way to change a role or an account's status ------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_employee_access(
    p_employee_id uuid,
    p_role        text    DEFAULT NULL,
    p_is_active   boolean DEFAULT NULL
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
    v_uid        uuid := auth.uid();
    v_target     public.profiles;
    v_new_role   text;
    v_new_active boolean;
    v_changed    boolean;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
    END IF;
    IF p_employee_id IS NULL THEN
        RAISE EXCEPTION 'An employee is required' USING ERRCODE = '22023';
    END IF;
    IF p_role IS NULL AND p_is_active IS NULL THEN
        RAISE EXCEPTION 'Nothing to change' USING ERRCODE = '22023';
    END IF;
    IF p_role IS NOT NULL AND p_role NOT IN ('owner', 'manager', 'employee') THEN
        RAISE EXCEPTION 'Invalid role' USING ERRCODE = '22023';
    END IF;

    -- All access changes run one at a time. The lock is released at commit or rollback.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chroniccare.update_employee_access', 0));

    -- The caller is checked after the lock, so it reflects every change committed before this one.
    IF NOT EXISTS (
        SELECT 1 FROM public.profiles AS a
        WHERE a.id = v_uid AND a.role = 'owner' AND a.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Only active owners can change employee access' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_target FROM public.profiles AS t WHERE t.id = p_employee_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employee not found' USING ERRCODE = 'P0002';
    END IF;

    v_new_role   := COALESCE(p_role, v_target.role);
    v_new_active := COALESCE(p_is_active, v_target.is_active IS TRUE);

    IF p_employee_id = v_uid AND (v_new_role <> v_target.role OR v_new_active IS NOT TRUE) THEN
        RAISE EXCEPTION 'You cannot change your own role or deactivate your own account' USING ERRCODE = '42501';
    END IF;

    IF v_target.role = 'owner' AND v_target.is_active IS TRUE
       AND (v_new_role <> 'owner' OR v_new_active IS NOT TRUE)
       AND NOT EXISTS (
           SELECT 1 FROM public.profiles AS o
           WHERE o.role = 'owner' AND o.is_active = TRUE AND o.id <> p_employee_id
       ) THEN
        RAISE EXCEPTION 'The last active owner cannot be demoted or deactivated' USING ERRCODE = '23514';
    END IF;

    v_changed := v_new_role <> v_target.role OR v_new_active IS DISTINCT FROM (v_target.is_active IS TRUE);
    IF v_changed THEN
        UPDATE public.profiles
           SET role = v_new_role, is_active = v_new_active, updated_at = pg_catalog.now()
         WHERE id = p_employee_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'id', p_employee_id, 'role', v_new_role, 'is_active', v_new_active, 'changed', v_changed
    );
END;
$$;

ALTER FUNCTION public.update_employee_access(uuid, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_employee_access(uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_employee_access(uuid, text, boolean) TO authenticated;

-- 5. Workload summary (SECURITY INVOKER: row-level security decides what is counted) ---------------------
CREATE OR REPLACE FUNCTION public.employee_workloads(p_employee_ids uuid[])
RETURNS TABLE (
    employee_id           uuid,
    active_patients       integer,
    pending_tasks         integer,
    in_progress_tasks     integer,
    completed_tasks       integer,
    overdue_tasks         integer,
    upcoming_appointments integer
)
    LANGUAGE sql STABLE SECURITY INVOKER
    SET search_path TO ''
AS $$
    SELECT
        e.id,
        (SELECT count(*)::integer
           FROM public.patient_assignments AS a
           JOIN public.patients AS p ON p.id = a.patient_id
          WHERE a.employee_id = e.id AND a.status = 'active'
            AND (a.ended_at IS NULL OR a.ended_at > pg_catalog.now())
            AND p.status = 'active'),
        (SELECT count(*)::integer FROM public.tasks AS t WHERE t.assigned_to = e.id AND t.status = 'pending'),
        (SELECT count(*)::integer FROM public.tasks AS t WHERE t.assigned_to = e.id AND t.status = 'in_progress'),
        (SELECT count(*)::integer FROM public.tasks AS t WHERE t.assigned_to = e.id AND t.status = 'completed'),
        (SELECT count(*)::integer FROM public.tasks AS t
          WHERE t.assigned_to = e.id AND t.status IN ('pending', 'in_progress')
            AND t.due_date IS NOT NULL AND t.due_date < pg_catalog.now()),
        (SELECT count(*)::integer FROM public.appointments AS ap
          WHERE ap.assigned_employee_id = e.id AND ap.status = 'scheduled'
            AND ap.appointment_date >= pg_catalog.now())
    -- At most 100 ids per call.
    FROM pg_catalog.unnest(p_employee_ids[1:100]) AS e(id);
$$;

ALTER FUNCTION public.employee_workloads(uuid[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.employee_workloads(uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.employee_workloads(uuid[]) TO authenticated;

-- 6. Index for the appointment counts and the upcoming-appointments list ---------------------------------
CREATE INDEX idx_appointments_assignee_scheduled
    ON public.appointments (assigned_employee_id, appointment_date)
    WHERE status = 'scheduled';

-- Verification: raise (and roll back everything) if anything is not as intended ---------------------------
DO $$
DECLARE
    v_profiles regclass := 'public.profiles'::regclass;
    v_fn       regprocedure;
    v_priv     text;
    v_pol      text;
BEGIN
    -- profiles: read-only for clients, one SELECT policy left
    FOREACH v_priv IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege('authenticated', v_profiles, v_priv) THEN
            RAISE EXCEPTION 'authenticated must not have % on profiles', v_priv;
        END IF;
    END LOOP;
    IF has_any_column_privilege('authenticated', v_profiles, 'INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'authenticated must not have column write privileges on profiles';
    END IF;
    IF NOT has_table_privilege('authenticated', v_profiles, 'SELECT') THEN
        RAISE EXCEPTION 'authenticated must still be able to read profiles';
    END IF;
    IF has_any_column_privilege('anon', v_profiles, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'anon must not have privileges on profiles';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = v_profiles AND relrowsecurity) THEN
        RAISE EXCEPTION 'RLS must stay enabled on profiles';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd <> 'SELECT') THEN
        RAISE EXCEPTION 'profiles must have no non-SELECT policy';
    END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles') <> 1 THEN
        RAISE EXCEPTION 'profiles must keep exactly its SELECT policy';
    END IF;

    -- the seven policies now require an active user
    FOREACH v_pol IN ARRAY ARRAY[
        'appointments|Employees can update assigned appointments',
        'appointments|Users can view authorized appointments',
        'tasks|Employees can update assigned tasks',
        'tasks|Users can view relevant tasks',
        'patient_assignments|Users can view relevant assignments',
        'activity_logs|Users can record their own activities',
        'activity_logs|Users can view authorized activity logs'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = split_part(v_pol, '|', 1) AND policyname = split_part(v_pol, '|', 2)
              AND COALESCE(qual, '') || COALESCE(with_check, '') LIKE '%is_active_user%'
        ) THEN
            RAISE EXCEPTION 'policy % does not require an active user', v_pol;
        END IF;
    END LOOP;

    -- SECURITY DEFINER functions: owner, definer, empty search_path
    FOREACH v_fn IN ARRAY ARRAY[
        'public.is_active_user()'::regprocedure,
        'public.update_employee_access(uuid, text, boolean)'::regprocedure
    ] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND prosecdef AND proowner = 'postgres'::regrole
                       AND proconfig @> ARRAY['search_path=""']) THEN
            RAISE EXCEPTION '% must be SECURITY DEFINER, owned by postgres, with an empty search_path', v_fn;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_proc p
                   CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                   WHERE p.oid = v_fn AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
            RAISE EXCEPTION 'PUBLIC still has EXECUTE on %', v_fn;
        END IF;
        IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
            RAISE EXCEPTION 'anon/service_role must not execute %', v_fn;
        END IF;
        IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') OR NOT has_function_privilege('postgres', v_fn, 'EXECUTE') THEN
            RAISE EXCEPTION 'authenticated and postgres must be able to execute %', v_fn;
        END IF;
    END LOOP;

    -- workload function is SECURITY INVOKER
    v_fn := 'public.employee_workloads(uuid[])'::regprocedure;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND NOT prosecdef AND proowner = 'postgres'::regrole
                   AND proconfig @> ARRAY['search_path=""']) THEN
        RAISE EXCEPTION '% must be SECURITY INVOKER, owned by postgres, with an empty search_path', v_fn;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p
               CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
               WHERE p.oid = v_fn AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')
       OR has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('service_role', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION 'execute privileges on % are wrong', v_fn;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_appointments_assignee_scheduled') THEN
        RAISE EXCEPTION 'idx_appointments_assignee_scheduled is missing';
    END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
