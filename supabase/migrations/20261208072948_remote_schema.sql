


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."is_assigned_to_patient"("target_patient_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.patient_assignments
        WHERE patient_id = target_patient_id
          AND employee_id = (SELECT auth.uid())
          AND status = 'active'
          AND (ended_at IS NULL OR ended_at > NOW())
    );
$$;


ALTER FUNCTION "public"."is_assigned_to_patient"("target_patient_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_owner"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = (SELECT auth.uid())
          AND role = 'owner'
          AND is_active = TRUE
    );
$$;


ALTER FUNCTION "public"."is_owner"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_owner_or_manager"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = (SELECT auth.uid())
          AND role IN ('owner', 'manager')
          AND is_active = TRUE
    );
$$;


ALTER FUNCTION "public"."is_owner_or_manager"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."next_patient_code"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
    v_role text;
    v_is_active boolean;
    v_next_number bigint;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_is_active
    FROM public.profiles AS p
    WHERE p.id = auth.uid();

    IF NOT FOUND
       OR v_is_active IS DISTINCT FROM TRUE
       OR v_role NOT IN ('owner', 'manager') THEN
        RAISE EXCEPTION 'Only active owners and managers can generate patient codes';
    END IF;

    v_next_number := pg_catalog.nextval(
        'public.patient_code_seq'::regclass
    );

    RETURN 'CC-' || pg_catalog.lpad(v_next_number::text, 4, '0');
END;
$$;


ALTER FUNCTION "public"."next_patient_code"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."patients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_code" "text" NOT NULL,
    "first_name" "text" NOT NULL,
    "last_name" "text" NOT NULL,
    "date_of_birth" "date",
    "contact_number" "text",
    "email" "text",
    "enrollment_date" "date" DEFAULT CURRENT_DATE,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "patients_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text", 'discharged'::"text"])))
);


ALTER TABLE "public"."patients" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."register_patient"("p_first_name" "text", "p_last_name" "text", "p_date_of_birth" "date", "p_contact_number" "text", "p_email" "text", "p_enrollment_date" "date", "p_notes" "text", "p_condition_ids" "uuid"[], "p_coordinator_id" "uuid" DEFAULT NULL::"uuid") RETURNS "public"."patients"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_patient public.patients;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = auth.uid()
          AND p.is_active = TRUE
          AND p.role IN ('owner', 'manager')
    ) THEN
        RAISE EXCEPTION 'Only active owners and managers can register patients';
    END IF;

    IF NULLIF(pg_catalog.btrim(p_first_name), '') IS NULL THEN
        RAISE EXCEPTION 'First name is required';
    END IF;

    IF NULLIF(pg_catalog.btrim(p_last_name), '') IS NULL THEN
        RAISE EXCEPTION 'Last name is required';
    END IF;

    -- Validate the selected coordinator before creating records.
    IF p_coordinator_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = p_coordinator_id
          AND p.role = 'employee'
          AND p.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Selected care coordinator is not an active employee'
            USING ERRCODE = '22023';
    END IF;

    -- Create the patient.
    INSERT INTO public.patients (
        patient_code,
        first_name,
        last_name,
        date_of_birth,
        contact_number,
        email,
        enrollment_date,
        status,
        notes
    )
    VALUES (
        public.next_patient_code(),
        pg_catalog.btrim(p_first_name),
        pg_catalog.btrim(p_last_name),
        p_date_of_birth,
        NULLIF(pg_catalog.btrim(p_contact_number), ''),
        NULLIF(pg_catalog.btrim(p_email), ''),
        COALESCE(p_enrollment_date, CURRENT_DATE),
        'active',
        NULLIF(pg_catalog.btrim(p_notes), '')
    )
    RETURNING * INTO v_patient;

    -- Add selected conditions.
    INSERT INTO public.patient_conditions (
        patient_id,
        condition_id
    )
    SELECT
        v_patient.id,
        selected.condition_id
    FROM (
        SELECT DISTINCT unnest(
            COALESCE(p_condition_ids, ARRAY[]::uuid[])
        ) AS condition_id
    ) AS selected
    WHERE selected.condition_id IS NOT NULL
    ON CONFLICT DO NOTHING;

    -- Create coordinator assignment if one was selected.
    IF p_coordinator_id IS NOT NULL THEN
        INSERT INTO public.patient_assignments (
            patient_id,
            employee_id,
            assigned_by,
            status
        )
        VALUES (
            v_patient.id,
            p_coordinator_id,
            auth.uid(),
            'active'
        );

        INSERT INTO public.activity_logs (
            patient_id,
            performed_by,
            activity_type,
            description
        )
        VALUES (
            v_patient.id,
            auth.uid(),
            'coordinator_assigned',
            'Assigned a care coordinator to patient ' || v_patient.patient_code
        );
    END IF;

    -- Record patient registration.
    INSERT INTO public.activity_logs (
        patient_id,
        performed_by,
        activity_type,
        description
    )
    VALUES (
        v_patient.id,
        auth.uid(),
        'patient_registered',
        'Registered patient ' || v_patient.patient_code
    );

    RETURN v_patient;
END;
$$;


ALTER FUNCTION "public"."register_patient"("p_first_name" "text", "p_last_name" "text", "p_date_of_birth" "date", "p_contact_number" "text", "p_email" "text", "p_enrollment_date" "date", "p_notes" "text", "p_condition_ids" "uuid"[], "p_coordinator_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."restrict_employee_appointment_updates"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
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

    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."restrict_employee_appointment_updates"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."restrict_employee_task_updates"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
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
       OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.priority IS DISTINCT FROM OLD.priority
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'Employees cannot modify management-controlled task fields';
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."restrict_employee_task_updates"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_patient"("p_patient_id" "uuid", "p_patch" "jsonb", "p_condition_ids" "uuid"[]) RETURNS "public"."patients"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
    v_patient public.patients;

    v_first_name text;
    v_last_name text;
    v_date_of_birth date;
    v_contact_number text;
    v_email text;
    v_enrollment_date date;
    v_notes text;

    v_conditions_changed boolean := FALSE;
    v_patient_changed boolean := FALSE;

    v_existing_conditions uuid[];
    v_requested_conditions uuid[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = auth.uid()
          AND p.is_active = TRUE
          AND p.role IN ('owner', 'manager')
    ) THEN
        RAISE EXCEPTION 'Only active owners and managers can update patients';
    END IF;

    IF p_patch IS NULL
       OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
        RAISE EXCEPTION 'Patient updates must be provided as a JSON object';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_object_keys(p_patch) AS keys(key)
        WHERE key NOT IN (
            'first_name',
            'last_name',
            'date_of_birth',
            'contact_number',
            'email',
            'enrollment_date',
            'notes'
        )
    ) THEN
        RAISE EXCEPTION 'Patient update contains unsupported fields';
    END IF;

    SELECT *
    INTO v_patient
    FROM public.patients
    WHERE id = p_patient_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Patient not found';
    END IF;

    -- Apply supplied fields while preserving omitted fields.

    v_first_name := CASE
        WHEN p_patch ? 'first_name'
        THEN pg_catalog.btrim(p_patch->>'first_name')
        ELSE v_patient.first_name
    END;

    v_last_name := CASE
        WHEN p_patch ? 'last_name'
        THEN pg_catalog.btrim(p_patch->>'last_name')
        ELSE v_patient.last_name
    END;

    v_date_of_birth := CASE
        WHEN p_patch ? 'date_of_birth'
        THEN NULLIF(p_patch->>'date_of_birth', '')::date
        ELSE v_patient.date_of_birth
    END;

    v_contact_number := CASE
        WHEN p_patch ? 'contact_number'
        THEN NULLIF(pg_catalog.btrim(p_patch->>'contact_number'), '')
        ELSE v_patient.contact_number
    END;

    v_email := CASE
        WHEN p_patch ? 'email'
        THEN NULLIF(pg_catalog.btrim(p_patch->>'email'), '')
        ELSE v_patient.email
    END;

    v_enrollment_date := CASE
        WHEN p_patch ? 'enrollment_date'
        THEN NULLIF(p_patch->>'enrollment_date', '')::date
        ELSE v_patient.enrollment_date
    END;

    v_notes := CASE
        WHEN p_patch ? 'notes'
        THEN NULLIF(pg_catalog.btrim(p_patch->>'notes'), '')
        ELSE v_patient.notes
    END;

    IF NULLIF(v_first_name, '') IS NULL THEN
        RAISE EXCEPTION 'First name is required';
    END IF;

    IF NULLIF(v_last_name, '') IS NULL THEN
        RAISE EXCEPTION 'Last name is required';
    END IF;

    -- Check whether patient fields actually changed.

    v_patient_changed :=
        v_first_name IS DISTINCT FROM v_patient.first_name
        OR v_last_name IS DISTINCT FROM v_patient.last_name
        OR v_date_of_birth IS DISTINCT FROM v_patient.date_of_birth
        OR v_contact_number IS DISTINCT FROM v_patient.contact_number
        OR v_email IS DISTINCT FROM v_patient.email
        OR v_enrollment_date IS DISTINCT FROM v_patient.enrollment_date
        OR v_notes IS DISTINCT FROM v_patient.notes;

    -- Check condition changes when an array is supplied.

    IF p_condition_ids IS NOT NULL THEN

        SELECT COALESCE(
            pg_catalog.array_agg(pc.condition_id ORDER BY pc.condition_id),
            ARRAY[]::uuid[]
        )
        INTO v_existing_conditions
        FROM public.patient_conditions AS pc
        WHERE pc.patient_id = p_patient_id;

        SELECT COALESCE(
            pg_catalog.array_agg(selected.condition_id ORDER BY selected.condition_id),
            ARRAY[]::uuid[]
        )
        INTO v_requested_conditions
        FROM (
            SELECT DISTINCT unnest(p_condition_ids) AS condition_id
        ) AS selected
        WHERE selected.condition_id IS NOT NULL;

        v_conditions_changed :=
            v_existing_conditions IS DISTINCT FROM v_requested_conditions;

    END IF;

    -- Update only if patient fields changed.

    IF v_patient_changed THEN
        UPDATE public.patients
        SET
            first_name = v_first_name,
            last_name = v_last_name,
            date_of_birth = v_date_of_birth,
            contact_number = v_contact_number,
            email = v_email,
            enrollment_date = v_enrollment_date,
            notes = v_notes,
            updated_at = pg_catalog.now()
        WHERE id = p_patient_id
        RETURNING * INTO v_patient;
    END IF;

    -- Synchronize condition associations if necessary.

    IF v_conditions_changed THEN

        DELETE FROM public.patient_conditions AS pc
        WHERE pc.patient_id = p_patient_id
          AND NOT (pc.condition_id = ANY(v_requested_conditions));

        INSERT INTO public.patient_conditions (
            patient_id,
            condition_id
        )
        SELECT
            p_patient_id,
            selected.condition_id
        FROM unnest(v_requested_conditions) AS selected(condition_id)
        ON CONFLICT DO NOTHING;

        -- Condition-only changes must also update updated_at.

        IF NOT v_patient_changed THEN
            UPDATE public.patients
            SET updated_at = pg_catalog.now()
            WHERE id = p_patient_id
            RETURNING * INTO v_patient;
        END IF;

    END IF;

    -- Log only when something actually changed.

    IF v_patient_changed OR v_conditions_changed THEN
        INSERT INTO public.activity_logs (
            patient_id,
            performed_by,
            activity_type,
            description
        )
        VALUES (
            p_patient_id,
            auth.uid(),
            'patient_updated',
            'Updated patient information for ' || v_patient.patient_code
        );
    END IF;

    RETURN v_patient;
END;
$$;


ALTER FUNCTION "public"."update_patient"("p_patient_id" "uuid", "p_patch" "jsonb", "p_condition_ids" "uuid"[]) OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."activity_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_id" "uuid",
    "performed_by" "uuid",
    "activity_type" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."activity_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."appointments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_id" "uuid" NOT NULL,
    "assigned_employee_id" "uuid",
    "appointment_date" timestamp with time zone NOT NULL,
    "appointment_type" "text" NOT NULL,
    "status" "text" DEFAULT 'scheduled'::"text" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "appointments_status_check" CHECK (("status" = ANY (ARRAY['scheduled'::"text", 'completed'::"text", 'missed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."appointments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conditions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "condition_name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."conditions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."patient_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_id" "uuid" NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "assigned_by" "uuid",
    "assigned_at" timestamp with time zone DEFAULT "now"(),
    "ended_at" timestamp with time zone,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "patient_assignments_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'completed'::"text", 'transferred'::"text"])))
);


ALTER TABLE "public"."patient_assignments" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."patient_code_seq"
    START WITH 1006
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."patient_code_seq" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."patient_conditions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_id" "uuid" NOT NULL,
    "condition_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."patient_conditions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "full_name" "text" NOT NULL,
    "email" "text",
    "role" "text" DEFAULT 'employee'::"text" NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "profiles_role_check" CHECK (("role" = ANY (ARRAY['owner'::"text", 'manager'::"text", 'employee'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "patient_id" "uuid",
    "assigned_to" "uuid",
    "created_by" "uuid",
    "title" "text" NOT NULL,
    "description" "text",
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "due_date" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "tasks_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text", 'urgent'::"text"]))),
    CONSTRAINT "tasks_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."tasks" OWNER TO "postgres";


ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conditions"
    ADD CONSTRAINT "conditions_condition_name_key" UNIQUE ("condition_name");



ALTER TABLE ONLY "public"."conditions"
    ADD CONSTRAINT "conditions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."patient_assignments"
    ADD CONSTRAINT "patient_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."patient_conditions"
    ADD CONSTRAINT "patient_conditions_patient_id_condition_id_key" UNIQUE ("patient_id", "condition_id");



ALTER TABLE ONLY "public"."patient_conditions"
    ADD CONSTRAINT "patient_conditions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."patients"
    ADD CONSTRAINT "patients_patient_code_key" UNIQUE ("patient_code");



ALTER TABLE ONLY "public"."patients"
    ADD CONSTRAINT "patients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_activity_patient" ON "public"."activity_logs" USING "btree" ("patient_id");



CREATE INDEX "idx_appointments_date" ON "public"."appointments" USING "btree" ("appointment_date");



CREATE INDEX "idx_appointments_status" ON "public"."appointments" USING "btree" ("status");



CREATE INDEX "idx_assignments_employee" ON "public"."patient_assignments" USING "btree" ("employee_id");



CREATE INDEX "idx_assignments_patient" ON "public"."patient_assignments" USING "btree" ("patient_id");



CREATE UNIQUE INDEX "idx_one_active_coordinator_per_patient" ON "public"."patient_assignments" USING "btree" ("patient_id") WHERE (("status" = 'active'::"text") AND ("ended_at" IS NULL));



CREATE INDEX "idx_patients_status" ON "public"."patients" USING "btree" ("status");



CREATE INDEX "idx_tasks_assigned_to" ON "public"."tasks" USING "btree" ("assigned_to");



CREATE INDEX "idx_tasks_due_date" ON "public"."tasks" USING "btree" ("due_date");



CREATE INDEX "idx_tasks_status" ON "public"."tasks" USING "btree" ("status");



CREATE OR REPLACE TRIGGER "enforce_employee_appointment_update_fields" BEFORE UPDATE ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."restrict_employee_appointment_updates"();



CREATE OR REPLACE TRIGGER "enforce_employee_task_update_fields" BEFORE UPDATE ON "public"."tasks" FOR EACH ROW EXECUTE FUNCTION "public"."restrict_employee_task_updates"();



ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."patient_assignments"
    ADD CONSTRAINT "patient_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."patient_assignments"
    ADD CONSTRAINT "patient_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."patient_assignments"
    ADD CONSTRAINT "patient_assignments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."patient_conditions"
    ADD CONSTRAINT "patient_conditions_condition_id_fkey" FOREIGN KEY ("condition_id") REFERENCES "public"."conditions"("id");



ALTER TABLE ONLY "public"."patient_conditions"
    ADD CONSTRAINT "patient_conditions_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE SET NULL;



CREATE POLICY "Authenticated users can view conditions" ON "public"."conditions" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Employees can update assigned appointments" ON "public"."appointments" FOR UPDATE TO "authenticated" USING (("assigned_employee_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("assigned_employee_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Employees can update assigned tasks" ON "public"."tasks" FOR UPDATE TO "authenticated" USING (("assigned_to" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("assigned_to" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Employees can view assigned patients" ON "public"."patients" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_assigned_to_patient"("patients"."id") AS "is_assigned_to_patient"));



CREATE POLICY "Managers can manage appointments" ON "public"."appointments" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can manage assignments" ON "public"."patient_assignments" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can manage conditions" ON "public"."conditions" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can manage patient conditions" ON "public"."patient_conditions" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can manage patients" ON "public"."patients" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can manage tasks" ON "public"."tasks" TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")) WITH CHECK (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Managers can view all patients" ON "public"."patients" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager"));



CREATE POLICY "Owners can manage profiles" ON "public"."profiles" TO "authenticated" USING (( SELECT "public"."is_owner"() AS "is_owner")) WITH CHECK (( SELECT "public"."is_owner"() AS "is_owner"));



CREATE POLICY "Users can record their own activities" ON "public"."activity_logs" FOR INSERT TO "authenticated" WITH CHECK ((("performed_by" = ( SELECT "auth"."uid"() AS "uid")) AND (("patient_id" IS NULL) OR ( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR ( SELECT "public"."is_assigned_to_patient"("activity_logs"."patient_id") AS "is_assigned_to_patient"))));



CREATE POLICY "Users can view authorized activity logs" ON "public"."activity_logs" FOR SELECT TO "authenticated" USING ((( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR (("performed_by" = ( SELECT "auth"."uid"() AS "uid")) AND (("patient_id" IS NULL) OR ( SELECT "public"."is_assigned_to_patient"("activity_logs"."patient_id") AS "is_assigned_to_patient")))));



CREATE POLICY "Users can view authorized appointments" ON "public"."appointments" FOR SELECT TO "authenticated" USING ((( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR ("assigned_employee_id" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "Users can view authorized patient conditions" ON "public"."patient_conditions" FOR SELECT TO "authenticated" USING ((( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR ( SELECT "public"."is_assigned_to_patient"("patient_conditions"."patient_id") AS "is_assigned_to_patient")));



CREATE POLICY "Users can view relevant assignments" ON "public"."patient_assignments" FOR SELECT TO "authenticated" USING ((( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR ("employee_id" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "Users can view relevant tasks" ON "public"."tasks" FOR SELECT TO "authenticated" USING ((( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager") OR ("assigned_to" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "Users can view their own profile or managers can view all" ON "public"."profiles" FOR SELECT TO "authenticated" USING ((("id" = ( SELECT "auth"."uid"() AS "uid")) OR ( SELECT "public"."is_owner_or_manager"() AS "is_owner_or_manager")));



ALTER TABLE "public"."activity_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conditions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."patient_assignments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."patient_conditions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."patients" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."tasks" ENABLE ROW LEVEL SECURITY;




ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";






















































































































































GRANT ALL ON FUNCTION "public"."is_assigned_to_patient"("target_patient_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_assigned_to_patient"("target_patient_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_owner"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_owner"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_owner_or_manager"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_owner_or_manager"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."next_patient_code"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."next_patient_code"() TO "authenticated";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."patients" TO "authenticated";
GRANT ALL ON TABLE "public"."patients" TO "service_role";



REVOKE ALL ON FUNCTION "public"."register_patient"("p_first_name" "text", "p_last_name" "text", "p_date_of_birth" "date", "p_contact_number" "text", "p_email" "text", "p_enrollment_date" "date", "p_notes" "text", "p_condition_ids" "uuid"[], "p_coordinator_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."register_patient"("p_first_name" "text", "p_last_name" "text", "p_date_of_birth" "date", "p_contact_number" "text", "p_email" "text", "p_enrollment_date" "date", "p_notes" "text", "p_condition_ids" "uuid"[], "p_coordinator_id" "uuid") TO "authenticated";



GRANT ALL ON FUNCTION "public"."restrict_employee_appointment_updates"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."restrict_employee_appointment_updates"() TO "service_role";



GRANT ALL ON FUNCTION "public"."restrict_employee_task_updates"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."restrict_employee_task_updates"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_patient"("p_patient_id" "uuid", "p_patch" "jsonb", "p_condition_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_patient"("p_patient_id" "uuid", "p_patch" "jsonb", "p_condition_ids" "uuid"[]) TO "authenticated";


















GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."activity_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."activity_logs" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."appointments" TO "authenticated";
GRANT ALL ON TABLE "public"."appointments" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."conditions" TO "authenticated";
GRANT ALL ON TABLE "public"."conditions" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."patient_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."patient_assignments" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."patient_conditions" TO "authenticated";
GRANT ALL ON TABLE "public"."patient_conditions" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































revoke delete on table "public"."activity_logs" from "anon";

revoke insert on table "public"."activity_logs" from "anon";

revoke references on table "public"."activity_logs" from "anon";

revoke select on table "public"."activity_logs" from "anon";

revoke trigger on table "public"."activity_logs" from "anon";

revoke truncate on table "public"."activity_logs" from "anon";

revoke update on table "public"."activity_logs" from "anon";

revoke references on table "public"."activity_logs" from "authenticated";

revoke trigger on table "public"."activity_logs" from "authenticated";

revoke truncate on table "public"."activity_logs" from "authenticated";

revoke delete on table "public"."appointments" from "anon";

revoke insert on table "public"."appointments" from "anon";

revoke references on table "public"."appointments" from "anon";

revoke select on table "public"."appointments" from "anon";

revoke trigger on table "public"."appointments" from "anon";

revoke truncate on table "public"."appointments" from "anon";

revoke update on table "public"."appointments" from "anon";

revoke references on table "public"."appointments" from "authenticated";

revoke trigger on table "public"."appointments" from "authenticated";

revoke truncate on table "public"."appointments" from "authenticated";

revoke delete on table "public"."conditions" from "anon";

revoke insert on table "public"."conditions" from "anon";

revoke references on table "public"."conditions" from "anon";

revoke select on table "public"."conditions" from "anon";

revoke trigger on table "public"."conditions" from "anon";

revoke truncate on table "public"."conditions" from "anon";

revoke update on table "public"."conditions" from "anon";

revoke references on table "public"."conditions" from "authenticated";

revoke trigger on table "public"."conditions" from "authenticated";

revoke truncate on table "public"."conditions" from "authenticated";

revoke delete on table "public"."patient_assignments" from "anon";

revoke insert on table "public"."patient_assignments" from "anon";

revoke references on table "public"."patient_assignments" from "anon";

revoke select on table "public"."patient_assignments" from "anon";

revoke trigger on table "public"."patient_assignments" from "anon";

revoke truncate on table "public"."patient_assignments" from "anon";

revoke update on table "public"."patient_assignments" from "anon";

revoke references on table "public"."patient_assignments" from "authenticated";

revoke trigger on table "public"."patient_assignments" from "authenticated";

revoke truncate on table "public"."patient_assignments" from "authenticated";

revoke delete on table "public"."patient_conditions" from "anon";

revoke insert on table "public"."patient_conditions" from "anon";

revoke references on table "public"."patient_conditions" from "anon";

revoke select on table "public"."patient_conditions" from "anon";

revoke trigger on table "public"."patient_conditions" from "anon";

revoke truncate on table "public"."patient_conditions" from "anon";

revoke update on table "public"."patient_conditions" from "anon";

revoke references on table "public"."patient_conditions" from "authenticated";

revoke trigger on table "public"."patient_conditions" from "authenticated";

revoke truncate on table "public"."patient_conditions" from "authenticated";

revoke delete on table "public"."patients" from "anon";

revoke insert on table "public"."patients" from "anon";

revoke references on table "public"."patients" from "anon";

revoke select on table "public"."patients" from "anon";

revoke trigger on table "public"."patients" from "anon";

revoke truncate on table "public"."patients" from "anon";

revoke update on table "public"."patients" from "anon";

revoke references on table "public"."patients" from "authenticated";

revoke trigger on table "public"."patients" from "authenticated";

revoke truncate on table "public"."patients" from "authenticated";

revoke delete on table "public"."profiles" from "anon";

revoke insert on table "public"."profiles" from "anon";

revoke references on table "public"."profiles" from "anon";

revoke select on table "public"."profiles" from "anon";

revoke trigger on table "public"."profiles" from "anon";

revoke truncate on table "public"."profiles" from "anon";

revoke update on table "public"."profiles" from "anon";

revoke references on table "public"."profiles" from "authenticated";

revoke trigger on table "public"."profiles" from "authenticated";

revoke truncate on table "public"."profiles" from "authenticated";

revoke delete on table "public"."tasks" from "anon";

revoke insert on table "public"."tasks" from "anon";

revoke references on table "public"."tasks" from "anon";

revoke select on table "public"."tasks" from "anon";

revoke trigger on table "public"."tasks" from "anon";

revoke truncate on table "public"."tasks" from "anon";

revoke update on table "public"."tasks" from "anon";

revoke references on table "public"."tasks" from "authenticated";

revoke trigger on table "public"."tasks" from "authenticated";

revoke truncate on table "public"."tasks" from "authenticated";


