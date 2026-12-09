import 'dotenv/config';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import authRoutes from './routes/auth.js';
import patientsRoutes from './routes/patients.js';
import temperaturesRoutes from './routes/temperatures.js';
import visitsRoutes from './routes/visits.js';
import adminRoutes from './routes/admin.js';
import notificationsRoutes from './routes/notifications.js';

export function createApp() {
  const app = new Hono();

  app.use(
    '*',
    cors({
      origin: process.env.CORS_ORIGIN || '*',
      allowHeaders: ['Content-Type', 'Authorization'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  app.get('/api/health', (c) => {
    return c.json({ ok: true, service: 'caretrack-hono-api' });
  });

  app.route('/api/auth', authRoutes);
  app.route('/api/patients', patientsRoutes);
  app.route('/api/temperatures', temperaturesRoutes);
  app.route('/api/visits', visitsRoutes);
  app.route('/api/admin', adminRoutes);
  app.route('/api/notifications', notificationsRoutes);

  app.onError((err, c) => {
    console.error('Unhandled API error:', err);
    return c.json({ error: err.message || 'Internal server error' }, 500);
  });

  return app;
}

export default createApp();
