import { Hono } from 'hono';
import { z } from 'zod';
import { createUserSupabaseClient } from '../lib/supabase.js';
import { getFacilityNowParts } from '../lib/timezone.js';
import { requireAuth } from '../middleware/auth.js';

const authRoutes = new Hono();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const forgotSchema = z.object({
  email: z.string().email(),
  redirectTo: z.string().url().optional(),
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Valid email and password are required' }, 400);
  }

  const supabase = createUserSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.session) {
    return c.json({ error: error?.message || 'Invalid login credentials' }, 401);
  }

  const authedClient = createUserSupabaseClient(data.session.access_token);
  const { data: profile, error: profileError } = await authedClient
    .from('profiles')
    .select('id, full_name, role')
    .eq('id', data.user.id)
    .single();

  if (profileError || !profile) {
    return c.json({ error: 'Account profile missing' }, 403);
  }

  return c.json({
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
    },
    user: { id: data.user.id, email: data.user.email },
    profile,
    facilityTime: getFacilityNowParts(),
  });
});

authRoutes.post('/forgot-password', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = forgotSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Valid email is required' }, 400);
  }

  const supabase = createUserSupabaseClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: parsed.data.redirectTo,
  });

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ message: 'Password reset email sent if the account exists.' });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  const profile = c.get('profile');
  return c.json({
    user: { id: user.id, email: user.email },
    profile,
    facilityTime: getFacilityNowParts(),
  });
});

export default authRoutes;
