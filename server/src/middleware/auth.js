import { createUserSupabaseClient } from '../lib/supabase.js';

export async function requireAuth(c, next) {
  const authHeader = c.req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return c.json({ error: 'Missing authorization token' }, 401);
  }

  const supabase = createUserSupabaseClient(token);
  const { data: userData, error: userError } = await supabase.auth.getUser(token);

  if (userError || !userData?.user) {
    return c.json({ error: 'Invalid or expired session token' }, 401);
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, role')
    .eq('id', userData.user.id)
    .single();

  if (profileError || !profile) {
    return c.json({ error: 'User profile or role not configured' }, 403);
  }

  c.set('user', userData.user);
  c.set('profile', profile);
  c.set('role', profile.role);
  c.set('supabase', supabase);

  await next();
}

export function requireRole(...allowedRoles) {
  return async (c, next) => {
    const role = c.get('role');
    if (!allowedRoles.includes(role)) {
      return c.json(
        { error: `Access denied for role '${role}'. Required: ${allowedRoles.join(' or ')}` },
        403
      );
    }
    await next();
  };
}

export function mapSupabaseError(error) {
  if (!error) return { status: 500, message: 'Unknown database error' };
  const code = error.code || '';
  if (code === '42501') return { status: 403, message: error.message };
  if (code === '23505') return { status: 409, message: error.message };
  if (code === 'P0002') return { status: 404, message: error.message };
  if (code === '22023' || code === 'P0001') return { status: 400, message: error.message };
  return { status: 400, message: error.message || 'Database request failed' };
}
