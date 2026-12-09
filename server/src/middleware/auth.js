import { createUserSupabaseClient } from '../lib/supabase.js';

const AUTH_CACHE = new Map();
const AUTH_CACHE_TTL_MS = 30_000;

function decodeJwtSub(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload?.sub || null;
  } catch {
    return null;
  }
}

export async function requireAuth(c, next) {
  const authHeader = c.req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return c.json({ error: 'Missing authorization token' }, 401);
  }

  const supabase = createUserSupabaseClient(token);
  const cached = AUTH_CACHE.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    c.set('user', cached.user);
    c.set('profile', cached.profile);
    c.set('role', cached.profile.role);
    c.set('supabase', supabase);
    await next();
    return;
  }

  const claimedSub = decodeJwtSub(token);
  const userPromise = supabase.auth.getUser(token);
  const profilePromise = claimedSub
    ? supabase.from('profiles').select('id, full_name, role').eq('id', claimedSub).single()
    : null;

  const { data: userData, error: userError } = await userPromise;

  if (userError || !userData?.user) {
    AUTH_CACHE.delete(token);
    return c.json({ error: 'Invalid or expired session token' }, 401);
  }

  const { data: profile, error: profileError } = profilePromise
    ? await profilePromise
    : await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', userData.user.id)
        .single();

  if (profileError || !profile || profile.id !== userData.user.id) {
    return c.json({ error: 'User profile or role not configured' }, 403);
  }

  if (AUTH_CACHE.size > 200) {
    AUTH_CACHE.clear();
  }
  AUTH_CACHE.set(token, {
    user: userData.user,
    profile,
    expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
  });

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
