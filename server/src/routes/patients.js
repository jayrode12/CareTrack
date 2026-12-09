import { Hono } from 'hono';
import { z } from 'zod';
import { getFacilityNowParts } from '../lib/timezone.js';
import { mapSupabaseError, requireAuth, requireRole } from '../middleware/auth.js';

const patientsRoutes = new Hono();

const admitSchema = z.object({
  name: z.string().trim().min(2, 'Full name is required'),
  age: z.coerce.number().int().min(0).max(130),
  gender: z.enum(['Male', 'Female', 'Other']),
  contact: z.string().trim().min(5, 'Contact is required'),
  emergency_contact: z.string().trim().min(5, 'Emergency contact is required'),
  address: z.string().trim().min(3, 'Address is required'),
  symptoms: z.string().trim().min(2, 'Symptoms are required'),
  admission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  waitlist_priority: z.boolean().optional(),
});

const moveBedSchema = z.object({
  target_bed_id: z.string().uuid(),
});

patientsRoutes.use('*', requireAuth);

patientsRoutes.get('/', async (c) => {
  const supabase = c.get('supabase');
  const facilityTime = getFacilityNowParts();
  const status = c.req.query('status') || 'admitted';
  const search = (c.req.query('search') || '').trim().toLowerCase();

  let query = supabase
    .from('patients')
    .select('*, beds(id, room, bed_number, status)')
    .order('created_at', { ascending: true });

  if (status !== 'all') {
    query = query.eq('status', status);
  }

  const { data: patients, error } = await query;
  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const patientIds = patients.map((p) => p.id);
  const [tempsRes, visitsRes, eligRes, outcomesRes] = await Promise.all([
    patientIds.length
      ? supabase
          .from('temperature_records')
          .select('*')
          .in('patient_id', patientIds)
          .eq('recorded_date', facilityTime.today)
      : { data: [], error: null },
    patientIds.length
      ? supabase
          .from('doctor_visits')
          .select('*')
          .in('patient_id', patientIds)
          .eq('visit_date', facilityTime.today)
      : { data: [], error: null },
    supabase.from('discharge_eligibility').select('*'),
    patientIds.length
      ? supabase.from('patient_outcomes').select('*').in('patient_id', patientIds)
      : { data: [], error: null },
  ]);

  const tempByPatient = new Map((tempsRes.data || []).map((t) => [t.patient_id, t]));
  const visitByPatient = new Map((visitsRes.data || []).map((v) => [v.patient_id, v]));
  const eligByPatient = new Map((eligRes.data || []).map((e) => [e.patient_id, e]));
  const outcomeByPatient = new Map((outcomesRes.data || []).map((o) => [o.patient_id, o]));

  let enriched = patients.map((p) => {
    const todayTemp = tempByPatient.get(p.id) || null;
    const todayVisit = visitByPatient.get(p.id) || null;
    const eligibility = eligByPatient.get(p.id) || null;
    const outcome = outcomeByPatient.get(p.id) || null;
    const isFeverToday =
      todayTemp?.status === 'recorded' && Number(todayTemp.temperature) >= 38.0;

    return {
      ...p,
      bed: p.beds || null,
      beds: undefined,
      today_temperature: todayTemp,
      today_visit: todayVisit,
      is_fever_today: isFeverToday,
      eligibility: eligibility
        ? {
            streak_days: eligibility.streak_days,
            is_eligible: eligibility.is_eligible,
            qualifying_dates: eligibility.qualifying_dates || [],
            has_fever_today: eligibility.has_fever_today,
          }
        : null,
      outcome,
    };
  });

  const allAdmitted = enriched.filter((p) => p.status === 'admitted');
  const summary = {
    admittedCount: allAdmitted.length,
    readingsDoneToday: allAdmitted.filter((p) => Boolean(p.today_temperature)).length,
    readingsPendingToday: allAdmitted.filter((p) => !p.today_temperature).length,
    feverNowCount: allAdmitted.filter((p) => p.is_fever_today).length,
    eligibleCount: allAdmitted.filter((p) => p.eligibility?.is_eligible).length,
  };

  if (search) {
    enriched = enriched.filter(
      (p) =>
        p.name.toLowerCase().includes(search) ||
        p.patient_code.toLowerCase().includes(search) ||
        (p.bed?.room || '').toLowerCase().includes(search)
    );
  }

  // Sort admitted worklist by pending first, then room + bed
  enriched.sort((a, b) => {
    if (a.status === 'admitted' && b.status === 'admitted') {
      const aPending = a.today_temperature ? 1 : 0;
      const bPending = b.today_temperature ? 1 : 0;
      if (aPending !== bPending) return aPending - bPending;
      const aRoom = `${a.bed?.room || 'ZZZ'}-${a.bed?.bed_number || ''}`;
      const bRoom = `${b.bed?.room || 'ZZZ'}-${b.bed?.bed_number || ''}`;
      return aRoom.localeCompare(bRoom);
    }
    return a.patient_code.localeCompare(b.patient_code);
  });

  return c.json({
    patients: enriched,
    summary,
    facilityTime,
  });
});

patientsRoutes.get('/:id', async (c) => {
  const supabase = c.get('supabase');
  const id = c.req.param('id');
  const facilityTime = getFacilityNowParts();

  const { data: patient, error } = await supabase
    .from('patients')
    .select('*, beds(id, room, bed_number, status)')
    .eq('id', id)
    .single();

  if (error || !patient) {
    return c.json({ error: 'Patient not found' }, 404);
  }

  const [tempsRes, visitsRes, eligRes, outcomeRes, profilesRes] = await Promise.all([
    supabase
      .from('temperature_records')
      .select('*')
      .eq('patient_id', id)
      .order('recorded_date', { ascending: false }),
    supabase
      .from('doctor_visits')
      .select('*')
      .eq('patient_id', id)
      .order('visit_date', { ascending: false }),
    supabase
      .from('discharge_eligibility')
      .select('*')
      .eq('patient_id', id)
      .maybeSingle(),
    supabase
      .from('patient_outcomes')
      .select('*')
      .eq('patient_id', id)
      .maybeSingle(),
    supabase.from('profiles').select('id, full_name, role'),
  ]);

  const profileMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr]));

  const temperatures = (tempsRes.data || []).map((t) => ({
    ...t,
    recorded_by_name: profileMap.get(t.recorded_by)?.full_name || 'Staff',
  }));

  const visits = (visitsRes.data || []).map((v) => ({
    ...v,
    doctor_name: profileMap.get(v.doctor_id)?.full_name || 'Doctor',
  }));

  const role = c.get('role');
  let corrections = [];
  if (role === 'nurse' || role === 'admin') {
    const tempIds = temperatures.map((t) => t.id);
    if (tempIds.length) {
      const { data: corrData } = await supabase
        .from('temperature_corrections')
        .select('*')
        .in('record_id', tempIds)
        .order('created_at', { ascending: false });
      corrections = corrData || [];
    }
  }

  return c.json({
    patient: {
      ...patient,
      bed: patient.beds || null,
      beds: undefined,
    },
    eligibility: eligRes.data || null,
    temperatures,
    visits,
    outcome: outcomeRes.data || null,
    corrections,
    facilityTime,
  });
});

patientsRoutes.post('/', requireRole('nurse', 'admin'), async (c) => {
  const supabase = c.get('supabase');
  const body = await c.req.json().catch(() => null);
  const parsed = admitSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid patient details' },
      400
    );
  }

  const d = parsed.data;
  const { data, error } = await supabase.rpc('admit_patient', {
    p_name: d.name,
    p_age: d.age,
    p_gender: d.gender,
    p_contact: d.contact,
    p_emergency_contact: d.emergency_contact,
    p_address: d.address,
    p_symptoms: d.symptoms,
    p_admission_date: d.admission_date || getFacilityNowParts().today,
    p_waitlist_priority: Boolean(d.waitlist_priority),
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data, 201);
});

patientsRoutes.post('/:id/move-bed', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = moveBedSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Valid target_bed_id is required' }, 400);
  }

  const { data, error } = await supabase.rpc('move_bed', {
    p_patient_id: id,
    p_target_bed_id: parsed.data.target_bed_id,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data);
});

export default patientsRoutes;
