import { Hono } from 'hono';
import { getFacilityNowParts } from '../lib/timezone.js';
import { mapSupabaseError, requireAuth } from '../middleware/auth.js';

const notificationsRoutes = new Hono();

notificationsRoutes.use('*', requireAuth);

notificationsRoutes.get('/', async (c) => {
  const supabase = c.get('supabase');
  const user = c.get('user');
  const facilityTime = getFacilityNowParts();

  const [notifRes, admittedRes, tempsTodayRes] = await Promise.all([
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('patients').select('id').eq('status', 'admitted'),
    supabase
      .from('temperature_records')
      .select('patient_id')
      .eq('recorded_date', facilityTime.today)
      .eq('status', 'recorded'),
  ]);

  if (notifRes.error) {
    const mapped = mapSupabaseError(notifRes.error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  const notifications = notifRes.data || [];
  const tempSet = new Set((tempsTodayRes.data || []).map((t) => t.patient_id));
  const pendingReadingsCount = (admittedRes.data || []).filter((p) => !tempSet.has(p.id)).length;

  return c.json({
    notifications,
    unreadCount: notifications.filter((n) => !n.is_read).length,
    pendingReadingsCount,
    facilityTime,
  });
});

notificationsRoutes.post('/:id/read', async (c) => {
  const supabase = c.get('supabase');
  const user = c.get('user');
  const id = c.req.param('id');

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json({ ok: true });
});

notificationsRoutes.post('/read-all', async (c) => {
  const supabase = c.get('supabase');
  const user = c.get('user');

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', user.id)
    .eq('is_read', false);

  if (error) {
    const mapped = mapSupabaseError(error);
    return c.json({ error: mapped.message }, mapped.status);
  }

  return c.json({ ok: true });
});

export default notificationsRoutes;
