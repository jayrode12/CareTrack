-- CareTrack Views & Transactional RPC Functions (003_functions.sql)

-- Helper: send notification to all users of a role
CREATE OR REPLACE FUNCTION public.notify_role(
  p_role text,
  p_title text,
  p_message text,
  p_type text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, title, message, type)
  SELECT id, p_title, p_message, p_type
  FROM public.profiles
  WHERE role = p_role;
END;
$$;

-- Helper: audit log writer
CREATE OR REPLACE FUNCTION public.write_audit(
  p_user_id uuid,
  p_action text,
  p_entity text,
  p_entity_id uuid,
  p_old jsonb,
  p_new jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (user_id, action, entity, entity_id, old_value, new_value)
  VALUES (p_user_id, p_action, p_entity, p_entity_id, p_old, p_new);
END;
$$;

-- View: discharge_eligibility
-- Computes eligibility and streak from the 3 most recent COMPLETE calendar days (today-1, today-2, today-3)
-- in FACILITY_TIMEZONE (Asia/Kolkata). Fever today (>= 38.0) also resets streak.
CREATE OR REPLACE VIEW public.discharge_eligibility AS
WITH today_ref AS (
  SELECT public.facility_today() AS today
),
admitted_patients AS (
  SELECT p.id AS patient_id, p.patient_code, p.name, p.bed_id, p.admission_date
  FROM public.patients p
  WHERE p.status = 'admitted'
    AND NOT EXISTS (
      SELECT 1 FROM public.patient_outcomes po WHERE po.patient_id = p.id
    )
),
day_readings AS (
  SELECT
    ap.patient_id,
    ap.patient_code,
    ap.name,
    ap.bed_id,
    ap.admission_date,
    tr.today,
    t0.status AS d0_status,
    t0.temperature AS d0_temp,
    t1.status AS d1_status,
    t1.temperature AS d1_temp,
    t1.recorded_date AS d1_date,
    t2.status AS d2_status,
    t2.temperature AS d2_temp,
    t2.recorded_date AS d2_date,
    t3.status AS d3_status,
    t3.temperature AS d3_temp,
    t3.recorded_date AS d3_date,
    (t0.status = 'recorded' AND t0.temperature >= 38.0) AS d0_fever,
    (t1.status = 'recorded' AND t1.temperature < 38.0) AS d1_clean,
    (t2.status = 'recorded' AND t2.temperature < 38.0) AS d2_clean,
    (t3.status = 'recorded' AND t3.temperature < 38.0) AS d3_clean
  FROM admitted_patients ap
  CROSS JOIN today_ref tr
  LEFT JOIN public.temperature_records t0
    ON t0.patient_id = ap.patient_id AND t0.recorded_date = tr.today
  LEFT JOIN public.temperature_records t1
    ON t1.patient_id = ap.patient_id AND t1.recorded_date = (tr.today - 1)
  LEFT JOIN public.temperature_records t2
    ON t2.patient_id = ap.patient_id AND t2.recorded_date = (tr.today - 2)
  LEFT JOIN public.temperature_records t3
    ON t3.patient_id = ap.patient_id AND t3.recorded_date = (tr.today - 3)
)
SELECT
  patient_id,
  patient_code,
  name,
  bed_id,
  admission_date,
  today AS reference_date,
  CASE
    WHEN COALESCE(d0_fever, false) THEN 0
    WHEN COALESCE(d1_clean, false) AND COALESCE(d2_clean, false) AND COALESCE(d3_clean, false) THEN 3
    WHEN COALESCE(d1_clean, false) AND COALESCE(d2_clean, false) THEN 2
    WHEN COALESCE(d1_clean, false) THEN 1
    ELSE 0
  END AS streak_days,
  (
    NOT COALESCE(d0_fever, false)
    AND COALESCE(d1_clean, false)
    AND COALESCE(d2_clean, false)
    AND COALESCE(d3_clean, false)
  ) AS is_eligible,
  CASE
    WHEN COALESCE(d0_fever, false) THEN ARRAY[]::date[]
    WHEN COALESCE(d1_clean, false) AND COALESCE(d2_clean, false) AND COALESCE(d3_clean, false) THEN ARRAY[d3_date, d2_date, d1_date]
    WHEN COALESCE(d1_clean, false) AND COALESCE(d2_clean, false) THEN ARRAY[d2_date, d1_date]
    WHEN COALESCE(d1_clean, false) THEN ARRAY[d1_date]
    ELSE ARRAY[]::date[]
  END AS qualifying_dates,
  d1_temp,
  d2_temp,
  d3_temp,
  d1_status,
  d2_status,
  d3_status,
  COALESCE(d0_fever, false) AS has_fever_today
FROM day_readings;

-- View: outcomes_summary (counts only confirmed outcomes, each patient once)
CREATE OR REPLACE VIEW public.outcomes_summary AS
WITH confirmed AS (
  SELECT
    COUNT(*) AS total_outcomes,
    COUNT(*) FILTER (WHERE outcome = 'deceased') AS deaths,
    COUNT(*) FILTER (WHERE outcome = 'recovered') AS recoveries
  FROM public.patient_outcomes
  WHERE confirmed_by IS NOT NULL
)
SELECT
  total_outcomes,
  deaths,
  recoveries,
  CASE WHEN total_outcomes > 0 THEN ROUND((deaths::numeric / total_outcomes::numeric) * 100, 1) ELSE 0 END AS mortality_pct,
  CASE WHEN total_outcomes > 0 THEN ROUND((recoveries::numeric / total_outcomes::numeric) * 100, 1) ELSE 0 END AS recovery_pct,
  CASE
    WHEN total_outcomes >= 20 AND (deaths::numeric / total_outcomes::numeric) * 100 > 15 THEN 'critical'
    WHEN total_outcomes > 0 AND total_outcomes < 20 AND (deaths::numeric / total_outcomes::numeric) * 100 > 15 THEN 'warning'
    ELSE 'normal'
  END AS alert_level
FROM confirmed;

-- Helper: promote next waitlisted patient into a newly freed bed
CREATE OR REPLACE FUNCTION public.promote_next_waitlisted(p_freed_bed_id uuid, p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_waitlisted public.patients%ROWTYPE;
  v_bed public.beds%ROWTYPE;
BEGIN
  SELECT * INTO v_waitlisted
  FROM public.patients
  WHERE status = 'waitlisted'
  ORDER BY waitlist_priority DESC, admission_date ASC, created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.beds
  SET status = 'occupied'
  WHERE id = p_freed_bed_id
  RETURNING * INTO v_bed;

  UPDATE public.patients
  SET status = 'admitted',
      bed_id = p_freed_bed_id,
      admission_date = public.facility_today()
  WHERE id = v_waitlisted.id
  RETURNING * INTO v_waitlisted;

  PERFORM public.notify_role(
    'nurse',
    'Waitlist Patient Promoted',
    v_waitlisted.patient_code || ' (' || v_waitlisted.name || ') assigned to ' || v_bed.room || ' / ' || v_bed.bed_number || '.',
    'info'
  );
  PERFORM public.notify_role(
    'admin',
    'Waitlist Patient Promoted',
    v_waitlisted.patient_code || ' (' || v_waitlisted.name || ') assigned to ' || v_bed.room || ' / ' || v_bed.bed_number || '.',
    'success'
  );

  PERFORM public.write_audit(
    p_actor_id,
    'promote_waitlist',
    'patients',
    v_waitlisted.id,
    jsonb_build_object('status', 'waitlisted'),
    jsonb_build_object('status', 'admitted', 'bed_id', p_freed_bed_id)
  );

  RETURN jsonb_build_object(
    'id', v_waitlisted.id,
    'patient_code', v_waitlisted.patient_code,
    'name', v_waitlisted.name,
    'bed_id', v_bed.id,
    'room', v_bed.room,
    'bed_number', v_bed.bed_number
  );
END;
$$;

-- 1. admit_patient RPC
CREATE OR REPLACE FUNCTION public.admit_patient(
  p_name text,
  p_age integer,
  p_gender text,
  p_contact text,
  p_emergency_contact text,
  p_address text,
  p_symptoms text,
  p_admission_date date DEFAULT public.facility_today(),
  p_waitlist_priority boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_bed public.beds%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_remaining integer;
  v_dup_id uuid;
BEGIN
  v_role := public.current_user_role();
  IF v_role NOT IN ('nurse', 'admin') THEN
    RAISE EXCEPTION 'Only nurse or admin can admit patients' USING ERRCODE = '42501';
  END IF;

  IF p_admission_date > public.facility_today() THEN
    RAISE EXCEPTION 'Admission date cannot be in the future' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_dup_id
  FROM public.patients
  WHERE status IN ('admitted', 'waitlisted')
    AND lower(trim(name)) = lower(trim(p_name))
    AND age = p_age
    AND trim(contact) = trim(p_contact)
  LIMIT 1;

  IF v_dup_id IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate patient detected (matching name, age, and contact)' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_bed
  FROM public.beds
  WHERE status = 'available'
  ORDER BY room ASC, bed_number ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF FOUND THEN
    UPDATE public.beds SET status = 'occupied' WHERE id = v_bed.id;

    INSERT INTO public.patients (
      name, age, gender, contact, emergency_contact, address, symptoms, admission_date, status, bed_id, waitlist_priority
    ) VALUES (
      trim(p_name), p_age, p_gender, trim(p_contact), trim(p_emergency_contact), trim(p_address), trim(p_symptoms),
      p_admission_date, 'admitted', v_bed.id, COALESCE(p_waitlist_priority, false)
    )
    RETURNING * INTO v_patient;

    SELECT COUNT(*) INTO v_remaining FROM public.beds WHERE status = 'available';
    IF v_remaining = 0 THEN
      PERFORM public.notify_role(
        'admin',
        'Facility Capacity Reached',
        'All 74 beds are now occupied. Incoming patients will be added to the waitlist.',
        'warning'
      );
    END IF;

    PERFORM public.write_audit(
      auth.uid(),
      'admit_patient',
      'patients',
      v_patient.id,
      NULL,
      jsonb_build_object('status', 'admitted', 'bed_id', v_bed.id, 'patient_code', v_patient.patient_code)
    );

    RETURN jsonb_build_object(
      'patient', to_jsonb(v_patient),
      'bed', to_jsonb(v_bed),
      'was_waitlisted', false
    );
  ELSE
    INSERT INTO public.patients (
      name, age, gender, contact, emergency_contact, address, symptoms, admission_date, status, bed_id, waitlist_priority
    ) VALUES (
      trim(p_name), p_age, p_gender, trim(p_contact), trim(p_emergency_contact), trim(p_address), trim(p_symptoms),
      p_admission_date, 'waitlisted', NULL, COALESCE(p_waitlist_priority, false)
    )
    RETURNING * INTO v_patient;

    PERFORM public.notify_role(
      'admin',
      'Patient Added to Waitlist',
      'Facility is at full capacity (74/74). ' || v_patient.patient_code || ' (' || v_patient.name || ') was waitlisted.',
      'warning'
    );

    PERFORM public.write_audit(
      auth.uid(),
      'waitlist_patient',
      'patients',
      v_patient.id,
      NULL,
      jsonb_build_object('status', 'waitlisted', 'patient_code', v_patient.patient_code)
    );

    RETURN jsonb_build_object(
      'patient', to_jsonb(v_patient),
      'bed', NULL,
      'was_waitlisted', true
    );
  END IF;
END;
$$;

-- 2. record_temperature RPC
CREATE OR REPLACE FUNCTION public.record_temperature(
  p_patient_id uuid,
  p_recorded_date date DEFAULT public.facility_today(),
  p_temperature numeric DEFAULT NULL,
  p_status text DEFAULT 'recorded',
  p_not_measured_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_rec public.temperature_records%ROWTYPE;
  v_is_fever boolean := false;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'nurse' THEN
    RAISE EXCEPTION 'Only nurses can record patient temperatures' USING ERRCODE = '42501';
  END IF;

  IF p_recorded_date > public.facility_today() THEN
    RAISE EXCEPTION 'Cannot record temperature for a future date' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Temperature can only be recorded for admitted patients' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.patient_outcomes WHERE patient_id = p_patient_id) THEN
    RAISE EXCEPTION 'Cannot record temperature for a patient with a pending or confirmed outcome' USING ERRCODE = '22023';
  END IF;

  IF p_recorded_date < v_patient.admission_date THEN
    RAISE EXCEPTION 'Cannot record temperature before patient admission date (%)' , v_patient.admission_date USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.temperature_records
    WHERE patient_id = p_patient_id AND recorded_date = p_recorded_date
  ) THEN
    RAISE EXCEPTION 'A temperature record already exists for this patient on %', p_recorded_date USING ERRCODE = '23505';
  END IF;

  IF p_status = 'recorded' THEN
    IF p_temperature IS NULL OR p_temperature < 30 OR p_temperature > 45 THEN
      RAISE EXCEPTION 'Temperature must be between 30.0 and 45.0 °C' USING ERRCODE = '22023';
    END IF;
    v_is_fever := (p_temperature >= 38.0);
  ELSIF p_status = 'not_measured' THEN
    IF p_not_measured_reason IS NULL OR length(trim(p_not_measured_reason)) = 0 THEN
      RAISE EXCEPTION 'A reason is required when marking temperature as Not measured' USING ERRCODE = '22023';
    END IF;
    p_temperature := NULL;
  ELSE
    RAISE EXCEPTION 'Invalid status: must be recorded or not_measured' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.temperature_records (
    patient_id, recorded_date, temperature, status, not_measured_reason, recorded_by, notes
  ) VALUES (
    p_patient_id, p_recorded_date, p_temperature, p_status, NULLIF(trim(p_not_measured_reason), ''), auth.uid(), NULLIF(trim(p_notes), '')
  )
  RETURNING * INTO v_rec;

  IF v_is_fever THEN
    PERFORM public.notify_role(
      'doctor',
      'Fever Detected',
      v_patient.patient_code || ' (' || v_patient.name || ') recorded ' || p_temperature::text || '°C on ' || p_recorded_date::text || '.',
      'critical'
    );
    PERFORM public.notify_role(
      'admin',
      'Fever Detected',
      v_patient.patient_code || ' (' || v_patient.name || ') recorded ' || p_temperature::text || '°C on ' || p_recorded_date::text || '.',
      'critical'
    );
  END IF;

  -- Only notify on backfill of a past day that newly makes the patient eligible
  IF p_recorded_date < public.facility_today()
     AND EXISTS (SELECT 1 FROM public.discharge_eligibility de WHERE de.patient_id = p_patient_id AND de.is_eligible = true) THEN
    PERFORM public.notify_role(
      'admin',
      'Patient Eligible for Discharge',
      v_patient.patient_code || ' (' || v_patient.name || ') now meets the 3-day fever-free criteria.',
      'success'
    );
  END IF;

  PERFORM public.write_audit(
    auth.uid(),
    'record_temperature',
    'temperature_records',
    v_rec.id,
    NULL,
    jsonb_build_object('patient_id', p_patient_id, 'recorded_date', p_recorded_date, 'temperature', p_temperature, 'status', p_status)
  );

  RETURN jsonb_build_object(
    'record', to_jsonb(v_rec),
    'is_fever', v_is_fever
  );
END;
$$;

-- 3. complete_visit RPC
CREATE OR REPLACE FUNCTION public.complete_visit(
  p_patient_id uuid,
  p_visit_date date DEFAULT public.facility_today(),
  p_diagnosis text DEFAULT '',
  p_treatment_plan text DEFAULT '',
  p_medication text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_follow_up text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_visit public.doctor_visits%ROWTYPE;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'doctor' THEN
    RAISE EXCEPTION 'Only doctors can complete rounds visits' USING ERRCODE = '42501';
  END IF;

  IF p_visit_date > public.facility_today() THEN
    RAISE EXCEPTION 'Visit date cannot be in the future' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id;
  IF NOT FOUND OR v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Visit can only be completed for an admitted patient' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.patient_outcomes WHERE patient_id = p_patient_id) THEN
    RAISE EXCEPTION 'Cannot complete visit for a patient with a pending or confirmed outcome' USING ERRCODE = '22023';
  END IF;

  IF p_visit_date < v_patient.admission_date THEN
    RAISE EXCEPTION 'Cannot record doctor visit before patient admission date (%)' , v_patient.admission_date USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.temperature_records
    WHERE patient_id = p_patient_id
      AND recorded_date = p_visit_date
      AND status = 'recorded'
  ) THEN
    RAISE EXCEPTION 'Temperature must be recorded by a nurse before the doctor visit can be completed.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.doctor_visits
    WHERE patient_id = p_patient_id AND visit_date = p_visit_date
  ) THEN
    RAISE EXCEPTION 'A doctor visit has already been recorded for this patient on %', p_visit_date USING ERRCODE = '23505';
  END IF;

  IF length(trim(COALESCE(p_diagnosis, ''))) = 0 OR length(trim(COALESCE(p_treatment_plan, ''))) = 0 THEN
    RAISE EXCEPTION 'Diagnosis and treatment plan are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.doctor_visits (
    patient_id, doctor_id, visit_date, diagnosis, treatment_plan, medication, notes, follow_up
  ) VALUES (
    p_patient_id, auth.uid(), p_visit_date, trim(p_diagnosis), trim(p_treatment_plan),
    NULLIF(trim(p_medication), ''), NULLIF(trim(p_notes), ''), NULLIF(trim(p_follow_up), '')
  )
  RETURNING * INTO v_visit;

  PERFORM public.write_audit(
    auth.uid(),
    'complete_visit',
    'doctor_visits',
    v_visit.id,
    NULL,
    jsonb_build_object('patient_id', p_patient_id, 'visit_date', p_visit_date, 'diagnosis', v_visit.diagnosis)
  );

  RETURN to_jsonb(v_visit);
END;
$$;

-- 4. declare_death RPC (doctor only, pending admin confirmation)
CREATE OR REPLACE FUNCTION public.declare_death(
  p_patient_id uuid,
  p_death_time timestamptz,
  p_death_cause text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_outcome public.patient_outcomes%ROWTYPE;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'doctor' THEN
    RAISE EXCEPTION 'Only doctors can declare death' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id;
  IF NOT FOUND OR v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Death can only be declared for an admitted patient' USING ERRCODE = '22023';
  END IF;

  IF p_death_time > now() THEN
    RAISE EXCEPTION 'Time of death cannot be in the future' USING ERRCODE = '22023';
  END IF;

  IF (p_death_time AT TIME ZONE public.facility_timezone())::date < v_patient.admission_date THEN
    RAISE EXCEPTION 'Death date cannot be before patient admission date (%)' , v_patient.admission_date USING ERRCODE = '22023';
  END IF;

  IF length(trim(COALESCE(p_death_cause, ''))) = 0 THEN
    RAISE EXCEPTION 'Cause of death is required' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.patient_outcomes WHERE patient_id = p_patient_id) THEN
    RAISE EXCEPTION 'An outcome already exists for this patient' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.patient_outcomes (
    patient_id, outcome, outcome_date, declared_by, confirmed_by, death_time, death_cause
  ) VALUES (
    p_patient_id, 'deceased', (p_death_time AT TIME ZONE public.facility_timezone())::date,
    auth.uid(), NULL, p_death_time, trim(p_death_cause)
  )
  RETURNING * INTO v_outcome;

  PERFORM public.notify_role(
    'admin',
    'Death Awaiting Confirmation',
    v_patient.patient_code || ' (' || v_patient.name || ') death declared by doctor. Cause: ' || trim(p_death_cause),
    'critical'
  );

  PERFORM public.write_audit(
    auth.uid(),
    'declare_death',
    'patient_outcomes',
    v_outcome.id,
    NULL,
    jsonb_build_object('patient_id', p_patient_id, 'death_time', p_death_time, 'death_cause', trim(p_death_cause), 'confirmed', false)
  );

  RETURN to_jsonb(v_outcome);
END;
$$;

-- 5. confirm_discharge RPC (admin only)
CREATE OR REPLACE FUNCTION public.confirm_discharge(p_patient_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_eligible boolean;
  v_freed_bed_id uuid;
  v_promoted jsonb;
  v_outcome public.patient_outcomes%ROWTYPE;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only admin can confirm discharge' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id FOR UPDATE;
  IF NOT FOUND OR v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Patient is not currently admitted' USING ERRCODE = '22023';
  END IF;

  SELECT is_eligible INTO v_eligible
  FROM public.discharge_eligibility
  WHERE patient_id = p_patient_id;

  IF NOT COALESCE(v_eligible, false) THEN
    RAISE EXCEPTION 'Patient does not meet the 3 consecutive fever-free complete calendar days requirement' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.patient_outcomes WHERE patient_id = p_patient_id) THEN
    RAISE EXCEPTION 'An outcome already exists for this patient' USING ERRCODE = '23505';
  END IF;

  v_freed_bed_id := v_patient.bed_id;

  INSERT INTO public.patient_outcomes (
    patient_id, outcome, outcome_date, declared_by, confirmed_by
  ) VALUES (
    p_patient_id, 'recovered', public.facility_today(), auth.uid(), auth.uid()
  )
  RETURNING * INTO v_outcome;

  UPDATE public.patients
  SET status = 'discharged', bed_id = NULL
  WHERE id = p_patient_id;

  IF v_freed_bed_id IS NOT NULL THEN
    UPDATE public.beds SET status = 'available' WHERE id = v_freed_bed_id;
    v_promoted := public.promote_next_waitlisted(v_freed_bed_id, auth.uid());
  END IF;

  PERFORM public.notify_role(
    'nurse',
    'Patient Discharged',
    v_patient.patient_code || ' (' || v_patient.name || ') has been discharged.',
    'success'
  );
  PERFORM public.notify_role(
    'admin',
    'Patient Discharged',
    v_patient.patient_code || ' (' || v_patient.name || ') discharge confirmed.',
    'success'
  );

  PERFORM public.write_audit(
    auth.uid(),
    'confirm_discharge',
    'patients',
    p_patient_id,
    jsonb_build_object('status', 'admitted', 'bed_id', v_freed_bed_id),
    jsonb_build_object('status', 'discharged', 'outcome_id', v_outcome.id, 'promoted', v_promoted)
  );

  RETURN jsonb_build_object(
    'outcome', to_jsonb(v_outcome),
    'freed_bed_id', v_freed_bed_id,
    'promoted_patient', v_promoted
  );
END;
$$;

-- 6. confirm_death RPC (admin only)
CREATE OR REPLACE FUNCTION public.confirm_death(p_patient_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_outcome public.patient_outcomes%ROWTYPE;
  v_freed_bed_id uuid;
  v_promoted jsonb;
  v_stats record;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only admin can confirm death' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id FOR UPDATE;
  IF NOT FOUND OR v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Patient is not currently admitted' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_outcome
  FROM public.patient_outcomes
  WHERE patient_id = p_patient_id AND outcome = 'deceased' AND confirmed_by IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No pending death declaration found for this patient' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.patient_outcomes
  SET confirmed_by = auth.uid()
  WHERE id = v_outcome.id
  RETURNING * INTO v_outcome;

  v_freed_bed_id := v_patient.bed_id;

  UPDATE public.patients
  SET status = 'deceased', bed_id = NULL
  WHERE id = p_patient_id;

  IF v_freed_bed_id IS NOT NULL THEN
    UPDATE public.beds SET status = 'available' WHERE id = v_freed_bed_id;
    v_promoted := public.promote_next_waitlisted(v_freed_bed_id, auth.uid());
  END IF;

  SELECT * INTO v_stats FROM public.outcomes_summary;
  IF v_stats.alert_level = 'critical' THEN
    PERFORM public.notify_role(
      'admin',
      'Critical Mortality Alert',
      'Mortality rate is ' || v_stats.mortality_pct || '% (' || v_stats.deaths || ' of ' || v_stats.total_outcomes || ' outcomes), exceeding the 15% benchmark.',
      'critical'
    );
  END IF;

  PERFORM public.notify_role(
    'nurse',
    'Death Confirmed',
    v_patient.patient_code || ' (' || v_patient.name || ') death confirmed by admin.',
    'info'
  );
  PERFORM public.notify_role(
    'admin',
    'Death Confirmed',
    v_patient.patient_code || ' (' || v_patient.name || ') death confirmed.',
    'info'
  );

  PERFORM public.write_audit(
    auth.uid(),
    'confirm_death',
    'patients',
    p_patient_id,
    jsonb_build_object('status', 'admitted', 'bed_id', v_freed_bed_id),
    jsonb_build_object('status', 'deceased', 'outcome_id', v_outcome.id, 'promoted', v_promoted)
  );

  RETURN jsonb_build_object(
    'outcome', to_jsonb(v_outcome),
    'freed_bed_id', v_freed_bed_id,
    'promoted_patient', v_promoted
  );
END;
$$;

-- 7. move_bed RPC (admin only)
CREATE OR REPLACE FUNCTION public.move_bed(p_patient_id uuid, p_target_bed_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_patient public.patients%ROWTYPE;
  v_target public.beds%ROWTYPE;
  v_old_bed_id uuid;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only admin can move patient beds' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id FOR UPDATE;
  IF NOT FOUND OR v_patient.status <> 'admitted' THEN
    RAISE EXCEPTION 'Only admitted patients can be moved' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target FROM public.beds WHERE id = p_target_bed_id FOR UPDATE;
  IF NOT FOUND OR v_target.status <> 'available' THEN
    RAISE EXCEPTION 'Target bed is not available' USING ERRCODE = '22023';
  END IF;

  v_old_bed_id := v_patient.bed_id;

  IF v_old_bed_id IS NOT NULL THEN
    UPDATE public.beds SET status = 'available' WHERE id = v_old_bed_id;
  END IF;

  UPDATE public.beds SET status = 'occupied' WHERE id = p_target_bed_id;
  UPDATE public.patients SET bed_id = p_target_bed_id WHERE id = p_patient_id RETURNING * INTO v_patient;

  PERFORM public.write_audit(
    auth.uid(),
    'move_bed',
    'patients',
    p_patient_id,
    jsonb_build_object('bed_id', v_old_bed_id),
    jsonb_build_object('bed_id', p_target_bed_id)
  );

  RETURN jsonb_build_object('patient', to_jsonb(v_patient), 'new_bed', to_jsonb(v_target));
END;
$$;

-- 8. request_temperature_correction RPC (nurse only)
CREATE OR REPLACE FUNCTION public.request_temperature_correction(
  p_record_id uuid,
  p_new_value numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_rec public.temperature_records%ROWTYPE;
  v_corr public.temperature_corrections%ROWTYPE;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'nurse' THEN
    RAISE EXCEPTION 'Only nurses can request temperature corrections' USING ERRCODE = '42501';
  END IF;

  IF p_new_value < 30 OR p_new_value > 45 THEN
    RAISE EXCEPTION 'Corrected temperature must be between 30.0 and 45.0 °C' USING ERRCODE = '22023';
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason is required for temperature correction' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rec FROM public.temperature_records WHERE id = p_record_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Temperature record not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.temperature_corrections (
    record_id, old_value, new_value, reason, requested_by
  ) VALUES (
    p_record_id, v_rec.temperature, p_new_value, trim(p_reason), auth.uid()
  )
  RETURNING * INTO v_corr;

  PERFORM public.notify_role(
    'admin',
    'Temperature Correction Requested',
    'Correction requested from ' || COALESCE(v_rec.temperature::text, 'Not measured') || '°C to ' || p_new_value::text || '°C.',
    'warning'
  );

  PERFORM public.write_audit(
    auth.uid(),
    'request_temperature_correction',
    'temperature_corrections',
    v_corr.id,
    jsonb_build_object('record_id', p_record_id, 'old_value', v_rec.temperature),
    jsonb_build_object('new_value', p_new_value, 'reason', trim(p_reason))
  );

  RETURN to_jsonb(v_corr);
END;
$$;

-- 9. review_temperature_correction RPC (admin only)
CREATE OR REPLACE FUNCTION public.review_temperature_correction(
  p_correction_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_corr public.temperature_corrections%ROWTYPE;
  v_rec public.temperature_records%ROWTYPE;
  v_patient public.patients%ROWTYPE;
BEGIN
  v_role := public.current_user_role();
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only admin can approve or reject temperature corrections' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_corr FROM public.temperature_corrections WHERE id = p_correction_id FOR UPDATE;
  IF NOT FOUND OR v_corr.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending correction request not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'approved' THEN
    UPDATE public.temperature_records
    SET temperature = v_corr.new_value,
        status = 'recorded',
        not_measured_reason = NULL
    WHERE id = v_corr.record_id
    RETURNING * INTO v_rec;

    SELECT * INTO v_patient FROM public.patients WHERE id = v_rec.patient_id;
    IF v_corr.new_value >= 38.0 THEN
      PERFORM public.notify_role(
        'doctor',
        'Fever Detected (Corrected Reading)',
        v_patient.patient_code || ' (' || v_patient.name || ') corrected to ' || v_corr.new_value::text || '°C on ' || v_rec.recorded_date::text || '.',
        'critical'
      );
      PERFORM public.notify_role(
        'admin',
        'Fever Detected (Corrected Reading)',
        v_patient.patient_code || ' (' || v_patient.name || ') corrected to ' || v_corr.new_value::text || '°C on ' || v_rec.recorded_date::text || '.',
        'critical'
      );
    END IF;

    IF EXISTS (SELECT 1 FROM public.discharge_eligibility de WHERE de.patient_id = v_rec.patient_id AND de.is_eligible = true) THEN
      PERFORM public.notify_role(
        'admin',
        'Patient Eligible for Discharge',
        v_patient.patient_code || ' (' || v_patient.name || ') now meets the 3-day fever-free criteria.',
        'success'
      );
    END IF;
  END IF;

  UPDATE public.temperature_corrections
  SET status = p_decision,
      approved_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_correction_id
  RETURNING * INTO v_corr;

  INSERT INTO public.notifications (user_id, title, message, type)
  VALUES (
    v_corr.requested_by,
    'Correction Request ' || initcap(p_decision),
    'Your temperature correction to ' || v_corr.new_value::text || '°C was ' || p_decision || '.',
    CASE WHEN p_decision = 'approved' THEN 'success' ELSE 'warning' END
  );

  PERFORM public.write_audit(
    auth.uid(),
    'review_temperature_correction_' || p_decision,
    'temperature_records',
    v_corr.record_id,
    jsonb_build_object('temperature', v_corr.old_value),
    jsonb_build_object('temperature', v_corr.new_value, 'decision', p_decision)
  );

  RETURN to_jsonb(v_corr);
END;
$$;
