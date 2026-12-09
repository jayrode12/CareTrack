import { Hono } from 'hono';
import { z } from 'zod';
import { getFacilityNowParts } from '../lib/timezone.js';
import { mapSupabaseError, requireAuth, requireRole } from '../middleware/auth.js';

const temperaturesRoutes = new Hono();

const recordTempSchema = z
  .object({
    patient_id: z.string().uuid(),
    recorded_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    temperature: z.coerce.number().min(30).max(45).nullable().optional(),
    status: z.enum(['recorded', 'not_measured']).default('recorded'),
    not_measured_reason: z.string().trim().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.status === 'recorded' && (val.temperature === null || val.temperature === undefined || Number.isNaN(val.temperature))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Temperature between 30.0 and 45.0 is required' });
    }
    if (val.status === 'not_measured' && (!val.not_measured_reason || val.not_measured_reason.length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Reason is required when marking Not measured' });
    }
  });

const correctionRequestSchema = z.object({
  new_value: z.coerce.number().min(30).max(45),
  reason: z.string().trim().min(3, 'Correction reason is required'),
});

const reviewCorrectionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

temperaturesRoutes.use('*', requireAuth);

temperaturesRoutes.post('/', requireRole('nurse'), async (c) => {
  const supabase = c.get('supabase');
  const body = await c.req.json().catch(() => null);
  const parsed = recordTempSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid temperature payload' },
      400
    );
  }

  const d = parsed.data;
  const { data, error } = await supabase.rpc('record_temperature', {
    p_patient_id: d.patient_id,
    p_recorded_date: d.recorded_date || getFacilityNowParts().today,
    p_temperature: d.status === 'recorded' ? Number(d.temperature.toFixed(1)) : null,
    p_status: d.status,
    p_not_measured_reason: d.not_measured_reason || null,
    p_notes: d.notes || null,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data, 201);
});

temperaturesRoutes.post('/:recordId/corrections', requireRole('nurse'), async (c) => {
  const supabase = c.get('supabase');
  const recordId = c.req.param('recordId');
  const body = await c.req.json().catch(() => null);
  const parsed = correctionRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid correction payload' },
      400
    );
  }

  const { data, error } = await supabase.rpc('request_temperature_correction', {
    p_record_id: recordId,
    p_new_value: Number(parsed.data.new_value.toFixed(1)),
    p_reason: parsed.data.reason,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data, 201);
});

temperaturesRoutes.get('/corrections', requireRole('nurse', 'admin'), async (c) => {
  const supabase = c.get('supabase');

  const [corrRes, recordsRes, patientsRes, profilesRes] = await Promise.all([
    supabase.from('temperature_corrections').select('*').order('created_at', { ascending: false }),
    supabase.from('temperature_records').select('id, patient_id, recorded_date, temperature, status'),
    supabase.from('patients').select('id, patient_code, name'),
    supabase.from('profiles').select('id, full_name'),
  ]);

  if (corrRes.error) {
    const mapped = mapSupabaseError(corrRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const recordMap = new Map((recordsRes.data || []).map((r) => [r.id, r]));
  const patientMap = new Map((patientsRes.data || []).map((p) => [p.id, p]));
  const profileMap = new Map((profilesRes.data || []).map((pr) => [pr.id, pr.full_name]));

  const corrections = (corrRes.data || []).map((item) => {
    const rec = recordMap.get(item.record_id) || null;
    const pat = rec ? patientMap.get(rec.patient_id) || null : null;
    return {
      ...item,
      recorded_date: rec?.recorded_date || null,
      patient_id: rec?.patient_id || null,
      patient_code: pat?.patient_code || '',
      patient_name: pat?.name || '',
      requested_by_name: profileMap.get(item.requested_by) || 'Nurse',
      approved_by_name: item.approved_by ? profileMap.get(item.approved_by) || 'Admin' : null,
    };
  });

  return c.json({ corrections });
});

temperaturesRoutes.post('/corrections/:id/review', requireRole('admin'), async (c) => {
  const supabase = c.get('supabase');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = reviewCorrectionSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Decision must be approved or rejected' }, 400);
  }

  const { data, error } = await supabase.rpc('review_temperature_correction', {
    p_correction_id: id,
    p_decision: parsed.data.decision,
  });

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json(data);
});

export default temperaturesRoutes;
