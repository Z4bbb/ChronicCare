# ChronicCare

**Care coordination for a small chronic care team.** Managers register patients, give each one a care coordinator, and hand out appointments and tasks. Employees see their own patients and their own work. ChronicCare shows what is late or unassigned, and keeps a record of who did what. Each morning an automation counts the appointments and has an AI write a short analysis for management.

It is a React app on Supabase, with n8n for the scheduled work and DeepSeek for the analysis. The rules about who may see and change what are enforced in the database, not only on the screen. All people in the pictures are invented.

![The owner's overview: totals, what needs attention, appointment activity and workload per coordinator](docs/images/overview.png)

## The problem

People with a chronic condition need regular contact: follow-ups, medication reviews, calls. When that is tracked by hand, a missed visit goes unnoticed, a patient ends up with no coordinator, and nobody can say who changed what. ChronicCare puts those gaps on the first screen. Decisions about care stay with people.

## How it works

```mermaid
flowchart TD
    manager["Owner or manager"] --> app["ChronicCare<br/>React"]
    employee["Employee"] --> app
    app -->|sign in| auth["Supabase Auth"]
    app -->|"read, or ask for a change"| rules{"Allowed for<br/>this person?"}
    rules -->|no| refuse["Refused, or not shown"]
    rules -->|yes| data[("Patients, assignments<br/>appointments, tasks")]
    data -->|"assigned to someone"| notes["Notification<br/>in the app"]
    data --> log["Activity log"]
    timer["Hourly job<br/>n8n"] -.-> remind["Find what is due soon<br/>or overdue"]
    data -.-> remind
    remind -.-> notes
    daily["Every morning<br/>n8n"] --> sum["Sort and count<br/>appointments"]
    data -.-> sum
    sum --> ai["Write the analysis<br/>DeepSeek"]
    ai --> report["Build the report"]
    report --> discord["Counts and alert<br/>Discord"]

    classDef rule fill:#007a6e,stroke:#003d37,color:#ffffff
    classDef outside fill:#e2e8f0,stroke:#003d37,color:#003d37
    classDef aiStep fill:#fbe122,stroke:#003d37,color:#003d37
    class rules,remind,log,notes rule
    class timer,daily,sum,report,discord outside
    class ai aiStep
```

Yellow is the only step where an AI is used. Green steps run inside PostgreSQL. Grey steps run in n8n, whose workflows are not in this repository yet.

**The ideas behind it**

- **The database decides.** Row-level security, functions and triggers check every request. Calling the API directly does not get around the screen.
- **Code counts, the AI explains.** Fixed code decides which appointments are overdue, missed or upcoming. DeepSeek only turns those figures into an overview, observations and up to three administrative recommendations. It is told not to give medical advice, and it changes nothing in the database.
- **One change, one step.** Registering a patient or changing a coordinator happens completely or not at all, together with its log entry.
- **History is kept.** Replacing a coordinator closes the old assignment instead of overwriting it.
- **Repeating is safe.** The reminder job can run twice or overlap, and still creates each reminder once.
- **Notifications say little.** They hold a date and a priority, never a patient's name, a task title or notes.

## Who can do what

| | Owner | Manager | Employee |
|---|:---:|:---:|:---:|
| See patients | All | All | Assigned to them |
| Register and edit patients, change coordinators | Yes | Yes | No |
| Schedule, reassign, reschedule or cancel appointments | Yes | Yes | No |
| Mark an appointment completed or missed, add notes | Yes | Yes | Their own, while it is scheduled |
| Create and edit tasks | Yes | Yes | No |
| Update a task's status | Yes | Yes | Their own |
| See employees and reports | Yes | Yes | No |
| Change roles, activate or deactivate accounts | Yes | No | No |

Owners cannot change their own role or deactivate themselves, so there is always at least one active owner.

## Screens

| | |
|---|---|
| ![One patient: details, conditions, coordinator, appointments, tasks and activity](docs/images/patient.png) | ![The task list filtered to overdue tasks](docs/images/tasks.png) |
| One patient, with everything that belongs to them | Tasks, opened from "Overdue tasks" on the overview |
| ![An employee's overview with their overdue tasks and next appointments](docs/images/my-day.png) | ![Reports on appointments, tasks and enrollment for the last 30 days](docs/images/reports.png) |
| What an employee sees: only their own work | Reports, for owners and managers |

The pictures show the real app on a local database filled with sample data.

## What was tested

Checked by hand on 25 December 2026, against a local Supabase with invented data:

| | Result |
|---|---|
| All 10 migrations on an empty database | Applied without errors |
| Reading eight tables without signing in | Refused for all eight |
| An employee with 8 of the 24 patients | Saw those 8 and no others |
| An employee trying to register a patient, schedule an appointment, create a task or edit a task's title | All refused by the database |
| An employee cancelling an appointment, or marking a future one missed, through the API | Refused |
| A manager changing a role, and an owner editing a profile directly | Refused |
| Both reminder functions run twice in a row | Reminders created the first time, none the second |

**There are no automated tests in this repository.** These checks cover the main access rules, not every screen or every combination. The n8n workflows and the AI analysis were not part of them.

## Try it

You need Node.js 20.19 or later (22.12 or later on version 22), Docker Desktop and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). In PowerShell:

```powershell
git clone https://github.com/Z4bbb/ChronicCare.git
Set-Location ChronicCare
npm install
supabase start
Copy-Item .env.example .env.local
```

`supabase start` creates the database and prints a project URL and a publishable (anon) key. Put both in `.env.local`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=the-publishable-key-it-printed
```

The database starts empty and the app has no sign-up page, so create the first owner yourself:

1. Open Supabase Studio at <http://127.0.0.1:54323> and add a user under **Authentication**, with a password and a confirmed email.
2. Run this in the **SQL Editor**, with that user's email:

```sql
insert into public.profiles (id, full_name, email, role)
select id, 'Your Name', email, 'owner'
from auth.users
where email = 'you@example.com';

insert into public.conditions (condition_name)
values ('Type 2 diabetes'), ('Hypertension'), ('Asthma');
```

Then start the app and open <http://localhost:5173>:

```powershell
npm run dev
```

Add colleagues the same way, with the role `manager` or `employee`.

**Reminders** need something to call `generate_appointment_reminders()` and `generate_task_reminders()` every hour with the service role key. In the original setup an n8n workflow does this. The **daily analysis** is a second n8n workflow and needs a DeepSeek API key and a Discord webhook. Neither workflow is in this repository yet. The app itself works without them.

| Command | |
|---|---|
| `npm run dev` | Start the app for development |
| `npm run build` | Check the types and build into `dist/` |
| `npm run preview` | Serve the build |
| `npm run lint` | Run ESLint |

## Known limitations

- Accounts cannot be created in the app. An administrator adds them in Supabase.
- The search box in the header is not connected yet. The search on each list works.
- Notifications appear only inside the app. No email or SMS is sent to employees.
- The AI analysis is written into the daily report inside n8n, but not delivered yet. The Discord messages carry only the counts.
- The unread count refreshes about once a minute, not instantly.
- Dates and times are always shown in Manila time.
- Appointments have no length, so overlapping ones are not detected.
- Completion dates exist only for tasks finished after tracking was added, and reports say so.
- It has not been reviewed against any health privacy law. Do not use it with real patient data as it is.

## Built with

| Part | Tool |
|---|---|
| App | React, TypeScript, Vite, React Router |
| Look | Tailwind CSS, shadcn, Base UI, Lucide icons, Recharts |
| Database, sign-in and API | Supabase (PostgreSQL 17) |
| Reminders and daily report | n8n, set up separately |
| AI analysis | DeepSeek |
| Daily report messages | Discord |

## Where things are

| | |
|---|---|
| [`src/pages`](src/pages) | One file per screen |
| [`src/components`](src/components) | The parts of each screen, grouped by topic |
| [`src/lib`](src/lib) | Every query and change sent to Supabase |
| [`src/auth`](src/auth) | Sign-in, roles and protected pages |
| [`supabase/migrations`](supabase/migrations) | The database: tables, access rules, functions and triggers |

The migrations are the best place to learn the rules. Most start with a comment on what they do and why, and stop with an error if the resulting permissions are not as intended.

## Security

The browser only gets the public anon key. The service role key must never go in a `VITE_` variable, because those are built into the app. `.env.local` is ignored by git.

For the daily analysis, DeepSeek receives appointment counts and, for each appointment, the patient code, type, date, status and the assigned employee's name. Patient names, contact details, conditions and notes are not sent.
