-- CareTrack Row Level Security (002_rls.sql)

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temperature_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temperature_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: authenticated users can view staff names and roles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (true);

-- Beds: all authenticated can view; only admin can modify directly
DROP POLICY IF EXISTS beds_select ON public.beds;
CREATE POLICY beds_select ON public.beds
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS beds_admin_write ON public.beds;
CREATE POLICY beds_admin_write ON public.beds
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- Patients: all authenticated can view; nurse/admin can insert; only admin can update
DROP POLICY IF EXISTS patients_select ON public.patients;
CREATE POLICY patients_select ON public.patients
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS patients_insert ON public.patients;
CREATE POLICY patients_insert ON public.patients
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('nurse', 'admin'));

DROP POLICY IF EXISTS patients_update_admin ON public.patients;
CREATE POLICY patients_update_admin ON public.patients
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- Temperature records: all authenticated can view; only nurse can insert; never directly updated
DROP POLICY IF EXISTS temp_select ON public.temperature_records;
CREATE POLICY temp_select ON public.temperature_records
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS temp_insert_nurse ON public.temperature_records;
CREATE POLICY temp_insert_nurse ON public.temperature_records
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'nurse' AND recorded_by = auth.uid());

-- Doctor visits: all authenticated can view; only doctor can insert; admin/nurse cannot write or edit
DROP POLICY IF EXISTS visits_select ON public.doctor_visits;
CREATE POLICY visits_select ON public.doctor_visits
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS visits_insert_doctor ON public.doctor_visits;
CREATE POLICY visits_insert_doctor ON public.doctor_visits
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'doctor' AND doctor_id = auth.uid());

-- Patient outcomes: all authenticated can view; doctor can declare pending death; only admin can confirm/insert discharge
DROP POLICY IF EXISTS outcomes_select ON public.patient_outcomes;
CREATE POLICY outcomes_select ON public.patient_outcomes
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS outcomes_insert_doctor_death ON public.patient_outcomes;
CREATE POLICY outcomes_insert_doctor_death ON public.patient_outcomes
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.current_user_role() = 'doctor' AND outcome = 'deceased' AND confirmed_by IS NULL AND declared_by = auth.uid())
    OR
    (public.current_user_role() = 'admin')
  );

DROP POLICY IF EXISTS outcomes_update_admin ON public.patient_outcomes;
CREATE POLICY outcomes_update_admin ON public.patient_outcomes
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS outcomes_delete_admin ON public.patient_outcomes;
CREATE POLICY outcomes_delete_admin ON public.patient_outcomes
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');

-- Temperature corrections: nurse requests, admin approves/rejects
DROP POLICY IF EXISTS corrections_select ON public.temperature_corrections;
CREATE POLICY corrections_select ON public.temperature_corrections
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('nurse', 'admin'));

DROP POLICY IF EXISTS corrections_insert_nurse ON public.temperature_corrections;
CREATE POLICY corrections_insert_nurse ON public.temperature_corrections
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'nurse' AND requested_by = auth.uid());

DROP POLICY IF EXISTS corrections_update_admin ON public.temperature_corrections;
CREATE POLICY corrections_update_admin ON public.temperature_corrections
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- Notifications: users read and update only their own
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Audit logs: only admin can view
DROP POLICY IF EXISTS audit_select_admin ON public.audit_logs;
CREATE POLICY audit_select_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'admin');
