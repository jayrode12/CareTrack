# CareTrack — Virus Quarantine & Treatment Facility Manager (MVP)

Full-stack quarantine facility management web application built with:
- **Frontend:** HTML, CSS, JavaScript, React (Vite + React Router + Recharts)
- **Backend:** Node.js + Hono (JWT & role verification layer proxying Supabase queries/RPCs)
- **Database & Auth:** Supabase (PostgreSQL, Row Level Security, transactional RPC functions, Auth)

> Disclaimer: Prototype with fictional data only. Real clinical deployment requires regulatory, privacy, and security review.

## 1. Prerequisites
- Node.js 20+
- A Supabase project (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)

## 2. Database Setup (Supabase)
Run the migration SQL files in order in your Supabase SQL Editor:
1. `supabase/migrations/001_schema.sql`
2. `supabase/migrations/002_rls.sql`
3. `supabase/migrations/003_functions.sql`

## 3. Environment Variables
Copy `.env.example` to `.env` (for `server/`) and `client/.env` (only `VITE_*` variables — **never** put `SUPABASE_SERVICE_ROLE_KEY` in `client/.env`):

```env
# Root / Server (.env)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
PORT=4000
CORS_ORIGIN=http://localhost:5173
FACILITY_TIMEZONE=Asia/Kolkata
CUTOFF_HOUR=14
```

```env
# Client (client/.env)
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_API_URL=http://localhost:4000
VITE_FACILITY_TIMEZONE=Asia/Kolkata
VITE_CUTOFF_HOUR=14
```

## 4. Install & Seed
```bash
npm install --prefix server
npm install --prefix client
npm --prefix server run seed
```

Demo accounts seeded (password `CareTrack@2026`):
- **Nurse:** `nurse@caretrack.local`
- **Doctor:** `doctor@caretrack.local`
- **Admin:** `admin@caretrack.local`

## 5. Run Locally
Start the Hono backend and React frontend in separate terminals:
```bash
npm --prefix server run dev
npm --prefix client run dev
```

## 6. Verification Suite (13 Required Scenarios)
With `.env` configured and the database seeded:
```bash
npm --prefix server run verify
```

## 7. Deploy to Vercel
1. Connect the GitHub repository (`https://github.com/jayrode12/CareTrack`) to Vercel.
2. Add environment variables in Vercel Project Settings:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
   - `FACILITY_TIMEZONE=Asia/Kolkata`
   - `CUTOFF_HOUR=14`
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_API_URL=` (leave empty on Vercel so `/api/*` resolves to the same origin serverless function)
3. Deploy using `vercel.json` (builds `client/dist` and serves Hono via `api/index.js`).
