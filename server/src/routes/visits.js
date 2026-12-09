import { Hono } from 'hono';
import { z } from 'zod';
import { getFacilityNowParts } from '../lib/timezone.js';
import { mapSupabaseError, requireAuth, requireRole } from '../middleware/auth.js';

const visitsRoutes = new Hono();

const completeVisitSchema = z.object({
  patient_id: z.string().uuid(),
  visit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  diagnosis: z.string().trim().min(2, 'Diagnosis is required'),
  treatment_plan: z.string().trim().min(2, 'Treatment plan is required'),
  medication: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
  follow_up: z.string().trim().nullable().optional(),
});

const declareDeathSchema = z.object({
  patient_id: z.string().uuid(),
  death_time: z.string().min(4, 'Time of death is required'),
  death_cause: z.string().trim().min(3, 'Cause of death is required'),
});

visitsRoutes.use('*', requireAuth);

visitsRoutes.get('/rounds', requireRole('doctor', 'admin'), async (c) => {
  const supabase = c.get('supabase');
  const facilityTime = getFacilityNowParts();
  const minDateObj = new Date(`${facilityTime.today}T00:00:00Z`);
  minDateObj.setUTCDate(minDateObj.getUTCDate() - 14);
  const minDate = minDateObj.toISOString().slice(0, 10);

  const [patientsRes, tempsRes, visitsRes, eligRes, outcomesRes] = await Promise.all([
    supabase
      .from('patients')
      .select('*, beds(id, room, bed_number)')
      .eq('status', 'admitted'),
    supabase
      .from('temperature_records')
      .select('*')
      .gte('recorded_date', minDate)
      .order('recorded_date', { ascending: false }),
    supabase
      .from('doctor_visits')
      .select('*')
      .eq('visit_date', facilityTime.today),
    supabase.from('discharge_eligibility').select('*'),
    supabase.from('patient_outcomes').select('*'),
  ]);

  if (patientsRes.error) {
    const mapped = mapSupabaseError(patientsRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const tempsByPatient = new Map();
  for (const t of tempsRes.data || []) {
    if (!tempsByPatient.has(t.patient_id)) tempsByPatient.set(t.patient_id, []);
    tempsByPatient.get(t.patient_id).push(t);
  }
  const visitTodayMap = new Map((visitsRes.data || []).map((v) => [v.patient_id, v]));
  const eligMap = new Map((eligRes.data || []).map((e) => [e.patient_id, e]));
  const outcomeMap = new Map((outcomesRes.data || []).map((o) => [o.patient_id, o]));

  const readyQueue = [];
  const awaitingNurse = [];
  const completedToday = [];
  const eligibleList = [];

  for (const p of patientsRes.data || []) {
    const pTemps = tempsByPatient.get(p.id) || [];
    const todayTemp = pTemps.find((t) => t.recorded_date === facilityTime.today) || null;
    const prevRecorded = pTemps.find(
      (t) => t.recorded_date < facilityTime.today && t.status === 'recorded'
    );
    const todayVisit = visitTodayMap.get(p.id) || null;
    const elig = eligMap.get(p.id) || null;
    const outcome = outcomeMap.get(p.id) || null;

    const hasRecordedToday = todayTemp?.status === 'recorded';
    const isFeverToday = hasRecordedToday && Number(todayTemp.temperature) >= 38.0;
    const isRisingTrend =
      hasRecordedToday &&
      prevRecorded &&
      Number(todayTemp.temperature) > Number(prevRecorded.temperature);

    const item = {
      ...p,
      bed: p.beds || null,
      beds: undefined,
      today_temperature: todayTemp,
      previous_temperature: prevRecorded || null,
      today_visit: todayVisit,
      is_fever_today: isFeverToday,
      is_rising_trend: isRisingTrend,
      eligibility: elig,
      outcome,
    };

    if (elig?.is_eligible) {
      eligibleList.push(item);
    }

    if (outcome?.outcome === 'deceased' && !outcome.confirmed_by) {
      continue;
    }

    if (todayVisit) {
      completedToday.push(item);
    } else if (hasRecordedToday) {
      readyQueue.push(item);
    } else {
      awaitingNurse.push(item);
    }
  }

  readyQueue.sort((a, b) => {
    if (a.is_fever_today !== b.is_fever_today) return a.is_fever_today ? -1 : 1;
    if (a.is_rising_trend !== b.is_rising_trend) return a.is_rising_trend ? -1 : 1;
    if (a.admission_date !== b.admission_date) {
      return a.admission_date.localeCompare(b.admission_date);
    }
    return Number(b.today_temperature?.temperature || 0) - Number(a.today_temperature?.temperature || 0);
  });

  return c.json({
    readyQueue,
    awaitingNurse,
    completedToday,
    eligibleList,
    facilityTime,
  });
});

visitsRoutes.post('/', requireRole('doctor'), async (c) => {
  const supabase = c.get('supabase');
  const body = await c.req.json().catch(() => null);
  const parsed = completeVisitSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid visit payload' },
      400
    );
  }

  const d = parsed.data;
  const { data, error } = await supabase.rpc('complete_visit', {
    p_patient_id: d.patient_id,
    p_visit_date: d.visit_date || getFacilityNowParts().today,
    p_diagnosis: d.diagnosis,
    p_treatment_plan: d.treatment_plan,
    p_medication: d.medication || null,
    p_notes: d.notes || null,
    p_follow_up: d.follow_up || null,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data, 201);
});

visitsRoutes.post('/declare-death', requireRole('doctor'), async (c) => {
  const supabase = c.get('supabase');
  const body = await c.req.json().catch(() => null);
  const parsed = declareDeathSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid death declaration payload' },
      400
    );
  }

  const d = parsed.data;
  const parsedDate = new Date(d.death_time);
  if (Number.isNaN(parsedDate.getTime())) {
    return c.json({ error: 'Invalid time of death' }, 400);
  }

  const { data, error } = await supabase.rpc('declare_death', {
    p_patient_id: d.patient_id,
    p_death_time: parsedDate.toISOString(),
    p_death_cause: d.death_cause,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data, 201);
});

export default visitsRoutes;
