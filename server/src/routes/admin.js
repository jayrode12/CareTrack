import { Hono } from 'hono';
import { getFacilityNowParts } from '../lib/timezone.js';
import { mapSupabaseError, requireAuth, requireRole } from '../middleware/auth.js';

const adminRoutes = new Hono();

adminRoutes.use('*', requireAuth);

adminRoutes.get('/dashboard', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');
  const facilityTime = getFacilityNowParts();

  const [
    bedsRes,
    patientsRes,
    tempsRes,
    visitsRes,
    eligRes,
    outcomesRes,
    summaryRes,
    corrRes,
  ] = await Promise.all([
    supabase.from('beds').select('*'),
    supabase.from('patients').select('id, patient_code, name, status, admission_date, bed_id'),
    supabase.from('temperature_records').select('patient_id, recorded_date, temperature, status').eq('recorded_date', facilityTime.today),
    supabase.from('doctor_visits').select('patient_id, visit_date').eq('visit_date', facilityTime.today),
    supabase.from('discharge_eligibility').select('*').eq('is_eligible', true),
    supabase.from('patient_outcomes').select('*'),
    supabase.from('outcomes_summary').select('*').single(),
    supabase.from('temperature_corrections').select('id').eq('status', 'pending'),
  ]);

  if (bedsRes.error || patientsRes.error || summaryRes.error) {
    const err = bedsRes.error || patientsRes.error || summaryRes.error;
    const mapped = mapSupabaseError(err);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const beds = bedsRes.data || [];
  const patients = patientsRes.data || [];
  const admitted = patients.filter((p) => p.status === 'admitted');
  const waitlisted = patients.filter((p) => p.status === 'waitlisted');
  const admittedIds = new Set(admitted.map((p) => p.id));
  const todayTemps = (tempsRes.data || []).filter((t) => admittedIds.has(t.patient_id));
  const todayVisits = (visitsRes.data || []).filter((v) => admittedIds.has(v.patient_id));
  const allOutcomes = outcomesRes.data || [];

  const recordedTodaySet = new Set(
    todayTemps.filter((t) => t.status === 'recorded').map((t) => t.patient_id)
  );
  const anyTempTodaySet = new Set(todayTemps.map((t) => t.patient_id));
  const visitTodaySet = new Set(todayVisits.map((v) => v.patient_id));

  const feverAlerts = todayTemps.filter(
    (t) => t.status === 'recorded' && Number(t.temperature) >= 38.0
  );
  const pendingDeaths = allOutcomes.filter(
    (o) => o.outcome === 'deceased' && !o.confirmed_by
  );

  // Build last 7 days admissions & discharges series
  const dailyMap = new Map();
  const baseDate = new Date(`${facilityTime.today}T00:00:00Z`);
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(baseDate);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, admissions: 0, discharges: 0 });
  }
  for (const p of patients) {
    if (dailyMap.has(p.admission_date)) {
      dailyMap.get(p.admission_date).admissions += 1;
    }
  }
  for (const o of allOutcomes) {
    if (o.confirmed_by && o.outcome === 'recovered' && dailyMap.has(o.outcome_date)) {
      dailyMap.get(o.outcome_date).discharges += 1;
    }
  }

  return c.json({
    facilityTime,
    kpis: {
      totalBeds: beds.length,
      occupiedBeds: beds.filter((b) => b.status === 'occupied').length,
      availableBeds: beds.filter((b) => b.status === 'available').length,
      admittedCount: admitted.length,
      waitlistCount: waitlisted.length,
      readingsDoneToday: recordedTodaySet.size,
      readingsPendingToday: admitted.filter((p) => !recordedTodaySet.has(p.id)).length,
      visitsDoneToday: visitTodaySet.size,
      visitsPendingToday: admitted.filter(
        (p) => recordedTodaySet.has(p.id) && !visitTodaySet.has(p.id)
      ).length,
      eligibleForDischarge: (eligRes.data || []).length,
      pendingDeathsCount: pendingDeaths.length,
      feverAlertsCount: feverAlerts.length,
      pendingCorrectionsCount: (corrRes.data || []).length,
    },
    outcomesSummary: summaryRes.data,
    dailySeries: Array.from(dailyMap.values()),
  });
});

adminRoutes.get('/beds', requireRole('admin', 'nurse', 'doctor'), async (c) => {
  const supabase = c.get('supabase');

  const [bedsRes, admittedRes, waitlistedRes] = await Promise.all([
    supabase.from('beds').select('*').order('room', { ascending: true }).order('bed_number', { ascending: true }),
    supabase.from('patients').select('id, patient_code, name, age, gender, admission_date, bed_id, symptoms').eq('status', 'admitted'),
    supabase.from('patients').select('id, patient_code, name, age, gender, admission_date, symptoms, waitlist_priority, created_at').eq('status', 'waitlisted').order('waitlist_priority', { ascending: false }).order('admission_date', { ascending: true }).order('created_at', { ascending: true }),
  ]);

  if (bedsRes.error) {
    const mapped = mapSupabaseError(bedsRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const patientByBed = new Map((admittedRes.data || []).map((p) => [p.bed_id, p]));
  const beds = (bedsRes.data || []).map((b) => ({
    ...b,
    patient: patientByBed.get(b.id) || null,
  }));

  return c.json({
    beds,
    waitlist: waitlistedRes.data || [],
  });
});

adminRoutes.get('/discharges', requireRole('admin', 'doctor'), async (c) => {
  const supabase = c.get('supabase');

  const [eligRes, bedsRes, historyRes, patientsRes, profilesRes] = await Promise.all([
    supabase.from('discharge_eligibility').select('*').eq('is_eligible', true).order('patient_code'),
    supabase.from('beds').select('id, room, bed_number'),
    supabase.from('patient_outcomes').select('*').eq('outcome', 'recovered').not('confirmed_by', 'is', null).order('outcome_date', { ascending: false }),
    supabase.from('patients').select('id, patient_code, name, age, gender, admission_date'),
    supabase.from('profiles').select('id, full_name'),
  ]);

  if (eligRes.error) {
    const mapped = mapSupabaseError(eligRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const bedMap = new Map((bedsRes.data || []).map((b) => [b.id, b]));
  const patientMap = new Map((patientsRes.data || []).map((p) => [p.id, p]));
  const profileMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr.full_name]));

  const eligible = (eligRes.data || []).map((e) => ({
    ...e,
    bed: e.bed_id ? bedMap.get(e.bed_id) || null : null,
  }));

  const history = (historyRes.data || []).map((o) => {
    const pat = patientMap.get(o.patient_id) || {};
    return {
      ...o,
      patient_code: pat.patient_code || '',
      patient_name: pat.name || '',
      confirmed_by_name: profileMap.get(o.confirmed_by) || 'Admin',
    };
  });

  return c.json({ eligible, history });
});

adminRoutes.post('/discharges/:patientId/confirm', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');
  const patientId = c.req.param('patientId');

  const { data, error } = await supabase.rpc('confirm_discharge', {
    p_patient_id: patientId,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data);
});

adminRoutes.get('/deaths', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');

  const [outcomesRes, patientsRes, bedsRes, profilesRes] = await Promise.all([
    supabase.from('patient_outcomes').select('*').eq('outcome', 'deceased').order('created_at', { ascending: false }),
    supabase.from('patients').select('id, patient_code, name, age, gender, bed_id, admission_date'),
    supabase.from('beds').select('id, room, bed_number'),
    supabase.from('profiles').select('id, full_name'),
  ]);

  if (outcomesRes.error) {
    const mapped = mapSupabaseError(outcomesRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const patMap = new Map((patientsRes.data || []).map((p) => [p.id, p]));
  const bedMap = new Map((bedsRes.data || []).map((b) => [b.id, b]));
  const profMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr.full_name]));

  const mappedRows = (outcomesRes.data || []).map((o) => {
    const p = patMap.get(o.patient_id) || {};
    return {
      ...o,
      patient_code: p.patient_code || '',
      patient_name: p.name || '',
      age: p.age,
      gender: p.gender,
      bed: p.bed_id ? bedMap.get(p.bed_id) || null : null,
      declared_by_name: profMap.get(o.declared_by) || 'Doctor',
      confirmed_by_name: o.confirmed_by ? profMap.get(o.confirmed_by) || 'Admin' : null,
    };
  });

  return c.json({
    pending: mappedRows.filter((r) => !r.confirmed_by),
    confirmed: mappedRows.filter((r) => Boolean(r.confirmed_by)),
  });
});

adminRoutes.post('/deaths/:patientId/confirm', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');
  const patientId = c.req.param('patientId');

  const { data, error } = await supabase.rpc('confirm_death', {
    p_patient_id: patientId,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data);
});

adminRoutes.get('/outcomes', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');

  const [summaryRes, outcomesRes, patientsRes, profilesRes] = await Promise.all([
    supabase.from('outcomes_summary').select('*').single(),
    supabase.from('patient_outcomes').select('*').not('confirmed_by', 'is', null).order('outcome_date', { ascending: false }),
    supabase.from('patients').select('id, patient_code, name, age, gender, admission_date'),
    supabase.from('profiles').select('id, full_name'),
  ]);

  if (summaryRes.error) {
    const mapped = mapSupabaseError(summaryRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const patMap = new Map((patientsRes.data || []).map((p) => [p.id, p]));
  const profMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr.full_name]));

  const records = (outcomesRes.data || []).map((o) => {
    const p = patMap.get(o.patient_id) || {};
    return {
      ...o,
      patient_code: p.patient_code || '',
      patient_name: p.name || '',
      declared_by_name: profMap.get(o.declared_by) || '',
      confirmed_by_name: profMap.get(o.confirmed_by) || '',
    };
  });

  return c.json({
    summary: summaryRes.data,
    benchmark: { mortality_pct: 15, recovery_pct: 85 },
    records,
  });
});

adminRoutes.get('/audit-logs', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');

  const [logsRes, profilesRes] = await Promise.all([
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.from('profiles').select('id, full_name, role'),
  ]);

  if (logsRes.error) {
    const mapped = mapSupabaseError(logsRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const profMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr]));
  const logs = (logsRes.data || []).map((l) => {
    const actor = l.user_id ? profMap.get(l.user_id) : null;
    return {
      ...l,
      actor_name: actor?.full_name || 'System',
      actor_role: actor?.role || '-',
    };
  });

  return c.json({ logs });
});

export default adminRoutes;
