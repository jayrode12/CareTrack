-- CareTrack Schema (001_schema.sql)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Sequence for patient codes P-1001+
CREATE SEQUENCE IF NOT EXISTS patient_code_seq START WITH 1001 INCREMENT BY 1;

-- Facility timezone helper functions
CREATE OR REPLACE FUNCTION public.facility_timezone()
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'Asia/Kolkata'::text;
$$;

CREATE OR REPLACE FUNCTION public.facility_today()
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE public.facility_timezone())::date;
$$;

CREATE OR REPLACE FUNCTION public.facility_hour()
RETURNS integer
LANGUAGE sql
STABLE
AS $$
  SELECT EXTRACT(HOUR FROM (now() AT TIME ZONE public.facility_timezone()))::integer;
$$;

-- 1. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('nurse', 'doctor', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Beds
CREATE TABLE IF NOT EXISTS public.beds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room text NOT NULL,
  bed_number text NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied')),
  UNIQUE (room, bed_number)
);

-- 3. Patients
CREATE TABLE IF NOT EXISTS public.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code text NOT NULL UNIQUE DEFAULT ('P-' || nextval('patient_code_seq')::text),
  name text NOT NULL,
  age integer NOT NULL CHECK (age >= 0 AND age <= 130),
  gender text NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
  contact text NOT NULL,
  emergency_contact text NOT NULL,
  address text NOT NULL,
  symptoms text NOT NULL,
  admission_date date NOT NULL DEFAULT public.facility_today(),
  status text NOT NULL CHECK (status IN ('waitlisted', 'admitted', 'discharged', 'deceased')),
  bed_id uuid UNIQUE REFERENCES public.beds(id),
  waitlist_priority boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patients_status ON public.patients(status);
CREATE INDEX IF NOT EXISTS idx_patients_dedup ON public.patients(lower(trim(name)), age, trim(contact));

-- 4. Temperature records
CREATE TABLE IF NOT EXISTS public.temperature_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  recorded_date date NOT NULL,
  temperature numeric(4,1) CHECK (temperature IS NULL OR (temperature >= 30 AND temperature <= 45)),
  status text NOT NULL CHECK (status IN ('recorded', 'not_measured')),
  not_measured_reason text,
  recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  UNIQUE (patient_id, recorded_date),
  CHECK (
    (status = 'recorded' AND temperature IS NOT NULL)
    OR
    (status = 'not_measured' AND temperature IS NULL AND not_measured_reason IS NOT NULL AND length(trim(not_measured_reason)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_temp_patient_date ON public.temperature_records(patient_id, recorded_date DESC);

-- 5. Doctor visits
CREATE TABLE IF NOT EXISTS public.doctor_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id uuid NOT NULL REFERENCES public.profiles(id),
  visit_date date NOT NULL,
  diagnosis text NOT NULL,
  treatment_plan text NOT NULL,
  medication text,
  notes text,
  follow_up text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, visit_date)
);

CREATE INDEX IF NOT EXISTS idx_visits_patient_date ON public.doctor_visits(patient_id, visit_date DESC);

-- 6. Patient outcomes (confirmed_by IS NULL = pending confirmation, e.g. doctor declared death)
CREATE TABLE IF NOT EXISTS public.patient_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('recovered', 'deceased')),
  outcome_date date NOT NULL,
  declared_by uuid NOT NULL REFERENCES public.profiles(id),
  confirmed_by uuid REFERENCES public.profiles(id),
  death_time timestamptz,
  death_cause text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Temperature corrections
CREATE TABLE IF NOT EXISTS public.temperature_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES public.temperature_records(id) ON DELETE CASCADE,
  old_value numeric(4,1),
  new_value numeric(4,1) NOT NULL CHECK (new_value >= 30 AND new_value <= 45),
  reason text NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id),
  approved_by uuid REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

-- 8. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  type text NOT NULL CHECK (type IN ('success', 'warning', 'critical', 'info')),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read, created_at DESC);

-- 9. Audit logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id),
  action text NOT NULL,
  entity text NOT NULL,
  entity_id uuid,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
