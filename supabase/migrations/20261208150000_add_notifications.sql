-- Notifications, milestone 1: the table plus assignment notifications for tasks and appointments.
--
-- 1. public.notifications
--      One row per recipient. Users can read their own rows and set read_at on them, nothing else.
--      Nobody but the table owner (and, for future n8n use, service_role INSERT) can create rows.
--      The default privileges in this schema grant ALL on new tables to anon/authenticated/service_role,
--      so every grant is reset below and then re-granted explicitly.
--
-- 2. public.notify_task_assignment() / public.notify_appointment_assignment()
--      The only SECURITY DEFINER functions in this migration, used as AFTER row triggers.
--      A user who assigns work cannot insert a notification for someone else, so the trigger writes it.
--      Safeguards: owned by postgres, empty search_path, every reference schema-qualified, no dynamic
--      SQL, no arguments, EXECUTE revoked from every client role (PostgreSQL does not check EXECUTE when
--      a trigger fires). The recipient is always the NEW assignee read from the changed row, and the
--      text is built from that row only. Nothing a client sends is used.
--
-- Events (and nothing else):
--   task created with assigned_to set / assigned_to changed to a different non-null assignee, while
--     the task is actionable (status pending or in_progress)
--   appointment created with assigned_employee_id set / assigned_employee_id changed to a different
--     non-null assignee, while the appointment is scheduled
--   Unassigning (NULL), an unchanged assignee, edits to other fields, and assignments on completed or
--   cancelled tasks / completed, missed or cancelled appointments create nothing. The previous assignee
--   is never notified. A completed or cancelled item that is reopened and reassigned in the same UPDATE
--   is checked against its NEW status, so it does notify.
--   The recipient must be an active profile (is_active = TRUE). The app only offers active employees and
--   the appointment RPCs enforce it, but task inserts are only constrained by a foreign key, so the
--   trigger quietly skips inactive recipients instead of changing task-assignment behavior. A manager
--   assigning something to themselves is still notified (not excluded by the requirements).
--
-- Duplicate protection: dedupe_key = type : entity id : new assignee : transaction id. A trigger that
-- fires twice for one change inside one transaction cannot create two rows, while a later reassignment
-- (new transaction), even back to the same person, is a new event and is notified.
--
-- Existing triggers on tasks and appointments are not touched; the new triggers are AFTER triggers that
-- never modify the row.
--
-- Message text contains no free-text or patient-identifying content: no task title or description, no
-- appointment type or notes, no patient name or code. Task: the priority and due date. Appointment: the
-- date and time. notifications.patient_id (a bare uuid) is still stored for the recipient only.
-- Notifications outlive reassignment, so the previous assignee keeps only this non-sensitive text.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------
CREATE TABLE public.notifications (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id uuid        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    type         text        NOT NULL,
    title        text        NOT NULL,
    body         text,
    severity     text        NOT NULL DEFAULT 'info',
    entity_type  text,
    entity_id    uuid,
    patient_id   uuid        REFERENCES public.patients (id) ON DELETE SET NULL,
    dedupe_key   text,
    read_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notifications_type_check
        CHECK (type IN ('task_assigned', 'appointment_assigned')),
    CONSTRAINT notifications_severity_check
        CHECK (severity IN ('info', 'warning', 'urgent')),
    CONSTRAINT notifications_entity_type_check
        CHECK (entity_type IS NULL OR entity_type IN ('task', 'appointment')),
    CONSTRAINT notifications_entity_pair_check
        CHECK ((entity_type IS NULL) = (entity_id IS NULL)),
    CONSTRAINT notifications_title_length_check
        CHECK (char_length(title) BETWEEN 1 AND 200),
    CONSTRAINT notifications_body_length_check
        CHECK (body IS NULL OR char_length(body) <= 1000)
);

ALTER TABLE public.notifications OWNER TO postgres;

CREATE INDEX idx_notifications_recipient_created
    ON public.notifications (recipient_id, created_at DESC, id DESC);

CREATE INDEX idx_notifications_recipient_unread
    ON public.notifications (recipient_id)
    WHERE read_at IS NULL;

CREATE UNIQUE INDEX uq_notifications_recipient_dedupe
    ON public.notifications (recipient_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own notifications"
    ON public.notifications FOR SELECT TO authenticated
    USING (recipient_id = (SELECT auth.uid()));

CREATE POLICY "Users can mark their own notifications as read"
    ON public.notifications FOR UPDATE TO authenticated
    USING (recipient_id = (SELECT auth.uid()))
    WITH CHECK (recipient_id = (SELECT auth.uid()));

-- Reset whatever the schema's default privileges granted, then grant only what is needed.
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;
-- Reserved for the future n8n integration: create rows only.
GRANT INSERT ON TABLE public.notifications TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Trigger functions (SECURITY DEFINER, deliberately narrow)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_task_assignment() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
    v_body     text;
    v_severity text;
BEGIN
    -- Unassigned: nobody to notify.
    IF NEW.assigned_to IS NULL THEN
        RETURN NULL;
    END IF;
    -- Same assignee as before: not an assignment event.
    IF TG_OP = 'UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
        RETURN NULL;
    END IF;
    -- Only actionable work, and only for active recipients.
    IF NEW.status NOT IN ('pending', 'in_progress') THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles AS pr WHERE pr.id = NEW.assigned_to AND pr.is_active = TRUE) THEN
        RETURN NULL;
    END IF;

    v_severity := CASE NEW.priority
        WHEN 'urgent' THEN 'urgent'
        WHEN 'high'   THEN 'warning'
        ELSE               'info'
    END;

    -- Priority is constrained to low/medium/high/urgent; no free text is used.
    v_body := 'Priority: ' || pg_catalog.initcap(NEW.priority)
        || COALESCE(' · Due ' || pg_catalog.to_char(NEW.due_date AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM'), '');

    INSERT INTO public.notifications
        (recipient_id, type, title, body, severity, entity_type, entity_id, patient_id, dedupe_key)
    VALUES (
        NEW.assigned_to,
        'task_assigned',
        'Task assigned to you',
        v_body,
        v_severity,
        'task',
        NEW.id,
        NEW.patient_id,
        'task_assigned:' || NEW.id::text || ':' || NEW.assigned_to::text || ':' || pg_catalog.txid_current()::text
    )
    ON CONFLICT DO NOTHING;

    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_appointment_assignment() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
    v_body text;
BEGIN
    IF NEW.assigned_employee_id IS NULL THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.assigned_employee_id IS NOT DISTINCT FROM OLD.assigned_employee_id THEN
        RETURN NULL;
    END IF;
    -- Only scheduled appointments, and only for active recipients.
    IF NEW.status <> 'scheduled' THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles AS pr WHERE pr.id = NEW.assigned_employee_id AND pr.is_active = TRUE) THEN
        RETURN NULL;
    END IF;

    v_body := 'Scheduled for '
        || pg_catalog.to_char(NEW.appointment_date AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM');

    INSERT INTO public.notifications
        (recipient_id, type, title, body, severity, entity_type, entity_id, patient_id, dedupe_key)
    VALUES (
        NEW.assigned_employee_id,
        'appointment_assigned',
        'Appointment assigned to you',
        v_body,
        'info',
        'appointment',
        NEW.id,
        NEW.patient_id,
        'appointment_assigned:' || NEW.id::text || ':' || NEW.assigned_employee_id::text || ':' || pg_catalog.txid_current()::text
    )
    ON CONFLICT DO NOTHING;

    RETURN NULL;
END;
$$;

ALTER FUNCTION public.notify_task_assignment() OWNER TO postgres;
ALTER FUNCTION public.notify_appointment_assignment() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.notify_task_assignment() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_appointment_assignment() FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Triggers (AFTER, so they never alter the row; WHEN keeps unrelated updates from calling the function)
-- ---------------------------------------------------------------------------
CREATE TRIGGER notify_task_assignment_after_insert
    AFTER INSERT ON public.tasks
    FOR EACH ROW WHEN (NEW.assigned_to IS NOT NULL AND NEW.status IN ('pending', 'in_progress'))
    EXECUTE FUNCTION public.notify_task_assignment();

CREATE TRIGGER notify_task_assignment_after_update
    AFTER UPDATE OF assigned_to ON public.tasks
    FOR EACH ROW WHEN (NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NEW.status IN ('pending', 'in_progress'))
    EXECUTE FUNCTION public.notify_task_assignment();

CREATE TRIGGER notify_appointment_assignment_after_insert
    AFTER INSERT ON public.appointments
    FOR EACH ROW WHEN (NEW.assigned_employee_id IS NOT NULL AND NEW.status = 'scheduled')
    EXECUTE FUNCTION public.notify_appointment_assignment();

CREATE TRIGGER notify_appointment_assignment_after_update
    AFTER UPDATE OF assigned_employee_id ON public.appointments
    FOR EACH ROW WHEN (NEW.assigned_employee_id IS NOT NULL AND NEW.assigned_employee_id IS DISTINCT FROM OLD.assigned_employee_id AND NEW.status = 'scheduled')
    EXECUTE FUNCTION public.notify_appointment_assignment();

-- ---------------------------------------------------------------------------
-- Verification: raise (and roll back the whole migration) if the result is wrong.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_table  regclass := 'public.notifications'::regclass;
    v_cols   text[];
    v_col    text;
    v_fn     regprocedure;
    v_role   text;
    v_priv   text;
    v_trg    record;
BEGIN
    -- structure
    SELECT array_agg(a.attname::text) INTO v_cols
      FROM pg_attribute a
     WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped;
    IF NOT (v_cols <@ ARRAY['id','recipient_id','type','title','body','severity','entity_type','entity_id',
                            'patient_id','dedupe_key','read_at','created_at']
        AND ARRAY['id','recipient_id','type','title','body','severity','entity_type','entity_id',
                  'patient_id','dedupe_key','read_at','created_at'] <@ v_cols) THEN
        RAISE EXCEPTION 'notifications has unexpected columns: %', v_cols;
    END IF;
    FOREACH v_col IN ARRAY ARRAY['id','recipient_id','type','title','severity','created_at'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = v_table AND attname = v_col AND attnotnull) THEN
            RAISE EXCEPTION 'notifications.% must be NOT NULL', v_col;
        END IF;
    END LOOP;

    -- constraints
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = v_table AND conname = 'notifications_type_check'
                   AND pg_get_constraintdef(oid) LIKE '%task_assigned%' AND pg_get_constraintdef(oid) LIKE '%appointment_assigned%') THEN
        RAISE EXCEPTION 'notifications_type_check is missing or wrong';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = v_table AND conname = 'notifications_severity_check'
                   AND pg_get_constraintdef(oid) LIKE '%info%' AND pg_get_constraintdef(oid) LIKE '%warning%'
                   AND pg_get_constraintdef(oid) LIKE '%urgent%') THEN
        RAISE EXCEPTION 'notifications_severity_check is missing or wrong';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = v_table AND conname = 'notifications_entity_type_check'
                   AND pg_get_constraintdef(oid) LIKE '%task%' AND pg_get_constraintdef(oid) LIKE '%appointment%') THEN
        RAISE EXCEPTION 'notifications_entity_type_check is missing or wrong';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = v_table AND conname = 'notifications_entity_pair_check') THEN
        RAISE EXCEPTION 'notifications_entity_pair_check is missing';
    END IF;

    -- indexes
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_notifications_recipient_created') THEN
        RAISE EXCEPTION 'idx_notifications_recipient_created is missing';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                   WHERE i.indrelid = v_table AND c.relname = 'idx_notifications_recipient_unread' AND i.indpred IS NOT NULL) THEN
        RAISE EXCEPTION 'idx_notifications_recipient_unread must be a partial index';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                   WHERE i.indrelid = v_table AND c.relname = 'uq_notifications_recipient_dedupe'
                     AND i.indisunique AND i.indpred IS NOT NULL) THEN
        RAISE EXCEPTION 'uq_notifications_recipient_dedupe must be a unique partial index';
    END IF;

    -- RLS and policies
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = v_table AND relrowsecurity) THEN
        RAISE EXCEPTION 'RLS is not enabled on notifications';
    END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications') <> 2 THEN
        RAISE EXCEPTION 'notifications must have exactly two policies';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications'
                   AND policyname = 'Users can view their own notifications' AND cmd = 'SELECT'
                   AND roles = '{authenticated}' AND qual IS NOT NULL) THEN
        RAISE EXCEPTION 'the SELECT policy is missing or wrong';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications'
                   AND policyname = 'Users can mark their own notifications as read' AND cmd = 'UPDATE'
                   AND roles = '{authenticated}' AND qual IS NOT NULL AND with_check IS NOT NULL) THEN
        RAISE EXCEPTION 'the UPDATE policy is missing or wrong (needs USING and WITH CHECK)';
    END IF;

    -- grants: no PUBLIC, nothing for anon, authenticated limited to SELECT + UPDATE(read_at), service_role INSERT only
    IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid = v_table AND a.grantee = 0) THEN
        RAISE EXCEPTION 'PUBLIC has privileges on notifications';
    END IF;
    FOREACH v_priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege('anon', v_table, v_priv) THEN
            RAISE EXCEPTION 'anon must not have % on notifications', v_priv;
        END IF;
    END LOOP;
    IF has_any_column_privilege('anon', v_table, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'anon must not have column privileges on notifications';
    END IF;
    IF NOT has_table_privilege('authenticated', v_table, 'SELECT') THEN
        RAISE EXCEPTION 'authenticated must be able to SELECT notifications';
    END IF;
    FOREACH v_priv IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege('authenticated', v_table, v_priv) THEN
            RAISE EXCEPTION 'authenticated must not have table-level % on notifications', v_priv;
        END IF;
    END LOOP;
    IF has_any_column_privilege('authenticated', v_table, 'INSERT,REFERENCES') THEN
        RAISE EXCEPTION 'authenticated must not have INSERT or REFERENCES on any notifications column';
    END IF;
    FOREACH v_col IN ARRAY v_cols LOOP
        IF has_column_privilege('authenticated', v_table, v_col, 'UPDATE') <> (v_col = 'read_at') THEN
            RAISE EXCEPTION 'authenticated UPDATE privilege on notifications.% is wrong (only read_at is allowed)', v_col;
        END IF;
    END LOOP;
    IF NOT has_table_privilege('service_role', v_table, 'INSERT') THEN
        RAISE EXCEPTION 'service_role must be able to INSERT notifications';
    END IF;
    FOREACH v_priv IN ARRAY ARRAY['SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege('service_role', v_table, v_priv) THEN
            RAISE EXCEPTION 'service_role must not have % on notifications', v_priv;
        END IF;
    END LOOP;
    IF has_any_column_privilege('service_role', v_table, 'SELECT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'service_role must not have column privileges on notifications';
    END IF;

    -- trigger functions
    FOREACH v_fn IN ARRAY ARRAY[
        'public.notify_task_assignment()'::regprocedure,
        'public.notify_appointment_assignment()'::regprocedure
    ] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND prosecdef) THEN
            RAISE EXCEPTION '% must be SECURITY DEFINER', v_fn;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND proowner = 'postgres'::regrole) THEN
            RAISE EXCEPTION '% must be owned by postgres', v_fn;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND proconfig @> ARRAY['search_path=""']) THEN
            RAISE EXCEPTION '% must set search_path to empty', v_fn;
        END IF;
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
    END LOOP;

    -- triggers: AFTER, row level, enabled, wired to the right function and event
    FOR v_trg IN
        SELECT * FROM (VALUES
            ('public.tasks'::regclass,        'notify_task_assignment_after_insert',        'public.notify_task_assignment()'::regprocedure,        4),
            ('public.tasks'::regclass,        'notify_task_assignment_after_update',        'public.notify_task_assignment()'::regprocedure,        16),
            ('public.appointments'::regclass, 'notify_appointment_assignment_after_insert', 'public.notify_appointment_assignment()'::regprocedure, 4),
            ('public.appointments'::regclass, 'notify_appointment_assignment_after_update', 'public.notify_appointment_assignment()'::regprocedure, 16)
        ) AS t(tbl, name, fn, event)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgrelid = v_trg.tbl AND tgname = v_trg.name AND tgfoid = v_trg.fn
              AND NOT tgisinternal AND tgenabled = 'O'
              AND (tgtype & 1) = 1                 -- row level
              AND (tgtype & 2) = 0                 -- AFTER
              AND (tgtype & v_trg.event) = v_trg.event
        ) THEN
            RAISE EXCEPTION 'trigger % is missing or wrong', v_trg.name;
        END IF;
        IF pg_get_triggerdef((SELECT t.oid FROM pg_trigger t WHERE t.tgrelid = v_trg.tbl AND t.tgname = v_trg.name))
               NOT LIKE '%WHEN%status%' THEN
            RAISE EXCEPTION 'trigger % must filter on status', v_trg.name;
        END IF;
    END LOOP;

    -- existing triggers on both tables are still in place
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.tasks'::regclass AND tgname = 'enforce_employee_task_update_fields' AND tgenabled = 'O')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.tasks'::regclass AND tgname = 'track_task_changes_before_update' AND tgenabled = 'O')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.appointments'::regclass AND tgname = 'enforce_employee_appointment_update_fields' AND tgenabled = 'O')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.appointments'::regclass AND tgname = 'log_appointment_changes_after_update' AND tgenabled = 'O') THEN
        RAISE EXCEPTION 'an existing task or appointment trigger is missing or disabled';
    END IF;
END;
$$;

-- New table: PostgREST's schema cache must refresh so it becomes available.
NOTIFY pgrst, 'reload schema';

COMMIT;
