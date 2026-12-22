# ChronicCare

Web app for coordinating the care of patients with chronic conditions: patient records, care coordinator assignment, appointments, tasks, notifications and reports, with owner, manager and employee roles.

## Features

| Area | What it does |
|---|---|
| Overview | Key metrics, items needing attention, your day, recent activity, appointment activity and coordinator workload |
| Patients | Search and filter, register, view history, assign or change the care coordinator |
| Appointments | Schedule, update, and mark completed, missed or cancelled |
| Tasks | Create, assign and track through to completion |
| Employees | Manage staff accounts and access (owners and managers) |
| Reports | Appointments, tasks and patient enrollment for a chosen period, in Manila time (owners and managers) |
| Settings | Profile, light or dark appearance, account and system information |
| Notifications | Alerts when work is assigned to you |

Access rules are enforced in the database with row level security, not only in the interface.

Appointment and task reminders are database functions meant to be called by a scheduled n8n workflow. The workflow is not in this repository.

## Stack

React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/Base UI, Recharts, React Router, Supabase (Auth, Postgres 17, row level security).

## Setup

Requires Node.js 22 (checked with 22.24.0) and a Supabase project.

```bash
npm ci
cp .env.example .env.local   # then fill in both values
npm run dev
```

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | Public anon key. Never use a service-role key here. |

## Database

The schema lives in `supabase/migrations/`. To run it locally you need Docker and the Supabase CLI:

```bash
supabase start
```

`supabase/config.toml` lists `seed.sql`, which is not in the repository, so a local database starts empty.

### First account

No migration creates a `profiles` row for a new auth user, and sign-in is refused without one. Create the user in Supabase Auth, then run:

```sql
insert into public.profiles (id, full_name, email, role)
values ('<auth user id>', '<name>', '<email>', 'owner');
```

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type check and production build |
| `npm run lint` | ESLint |
| `npm run preview` | Serve the build |

There are no automated tests yet.

## Layout

| Path | Holds |
|---|---|
| `src/pages/` | One component per route |
| `src/components/` | UI by feature; `ui/` is shared primitives |
| `src/lib/` | Data access and business logic |
| `src/hooks/` | React hooks |
| `src/auth/` | Session, roles, route protection |
| `src/config/navigation.ts` | Navigation and role restrictions |
