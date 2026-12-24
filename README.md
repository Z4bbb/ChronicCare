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

Yellow is the only step where an AI is used. Green steps run inside PostgreSQL. Grey steps run in n8n, from the files in [`workflows`](workflows).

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

112 automated tests, last run on 25 December 2026. All passed:

| | What it covers |
|---|---|
| Logic (21 tests) | Manila dates and time, report periods, search, form checks, which actions each role is offered |
| Database (68) | All 11 migrations on an empty database, then every role through the real API: what each one sees and may not change, logging, notifications, reminders, changes arriving at the same moment |
| n8n workflows (10) | Sorting and counting, what is sent to DeepSeek and Discord, an empty or odd AI answer, no secrets in the files. One more test in the database set sends the reminder workflow's real requests |
| Browser (13) | Every screen as owner, manager and employee, signing in, a failed request, and the main tasks from registering a patient to completing a task |

They found two faults, both fixed in this repository: deactivated employees could still read their patients and notifications through the API, and the daily workflow asked the database for the same lists once per appointment instead of once.

**What they do not show.** DeepSeek and Discord are replaced by stand-ins, and the workflow steps run in a small imitation of n8n, so the quality of the AI's writing and the real delivery are not tested. Not every combination of filters and forms is covered in the browser.

With Docker Desktop, the Supabase CLI and Google Chrome, run everything with:

```powershell
npm run test:all
```

It starts its own database beside any you already use, fills it with invented people and removes it at the end. It refuses to run against a database that is not on your computer. `npm test` runs only the tests that need no database.

## Try it

You need Node.js 22.13 or later on version 22, or version 24, Docker Desktop and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). In PowerShell:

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

**Reminders** need something to call `generate_appointment_reminders()` and `generate_task_reminders()` every hour with the service role key. Import [`workflows/reminders.json`](workflows/reminders.json) into n8n for this. The **daily analysis** is [`workflows/daily-report.json`](workflows/daily-report.json) and also needs a DeepSeek API key and a Discord webhook. Both files hold placeholders such as `YOUR-PROJECT` where your own values go, and the credentials must be chosen again after importing. Set the n8n time zone to `Asia/Manila`, or the daily report runs at 8:00 somewhere else. The app itself works without them.

| Command | |
|---|---|
| `npm run dev` | Start the app for development |
| `npm run build` | Check the types and build into `dist/` |
| `npm run preview` | Serve the build |
| `npm run lint` | Run ESLint |
| `npm test` | Run the tests that need no database |
| `npm run test:all` | Run every check and test |

## Known limitations

- Accounts cannot be created in the app. An administrator adds them in Supabase.
- The search box in the header is not connected yet. The search on each list works.
- Notifications appear only inside the app. No email or SMS is sent to employees.
- The AI analysis is written into the daily report inside n8n, but not delivered yet. The Discord messages carry only the counts.
- When someone signs out and another person signs in on the same tab, the app opens the page that was left. They see only their own data.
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
| Reminders and daily report | n8n |
| AI analysis | DeepSeek |
| Tests | Vitest, Playwright |
| Daily report messages | Discord |

## Where things are

| | |
|---|---|
| [`src/pages`](src/pages) | One file per screen |
| [`src/components`](src/components) | The parts of each screen, grouped by topic |
| [`src/lib`](src/lib) | Every query and change sent to Supabase |
| [`src/auth`](src/auth) | Sign-in, roles and protected pages |
| [`supabase/migrations`](supabase/migrations) | The database: tables, access rules, functions and triggers |
| [`workflows`](workflows) | The two n8n workflows, without keys |
| [`tests`](tests) | All automated tests |

The migrations are the best place to learn the rules. Most start with a comment on what they do and why, and stop with an error if the resulting permissions are not as intended.

## Security

The browser only gets the public anon key. The service role key must never go in a `VITE_` variable, because those are built into the app. `.env.local` is ignored by git.

In n8n, keep the service role key and the Discord webhook in credentials rather than in the workflow steps, and never commit an export that contains them.

Deactivating an account ends its access to patients, work and notifications at once, even in a session that is already open.

For the daily analysis, DeepSeek receives appointment counts and, for each appointment, the patient code, type, date, status and the assigned employee's name. Patient names, contact details, conditions and notes are not sent. Discord receives the counts and each employee's name with their number of appointments.
