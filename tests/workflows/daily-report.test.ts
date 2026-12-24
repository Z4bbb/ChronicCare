import { describe, expect, it } from 'vitest'
import { loadWorkflow, runWorkflow } from '../support/n8n'

const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
const patients = [
  { id: 'p1', first_name: 'Arthur', last_name: 'Quill', patient_code: 'CC-0101', status: 'active', email: 'arthur@example.com', contact_number: '555-0110', notes: 'Private note' },
  { id: 'p2', first_name: 'Beatrice', last_name: 'Vance', patient_code: 'CC-0102', status: 'active' },
]
const profiles = [
  { id: 'e1', full_name: 'Nadia Cole', role: 'employee', is_active: true },
  { id: 'e2', full_name: 'Dana Frost', role: 'employee', is_active: false },
]
const visit = (status: string, days: number, employee: string | null = 'e1', patient = 'p1') => ({
  patient_id: patient, assigned_employee_id: employee, appointment_type: 'Follow-up', appointment_date: at(days), status, notes: 'Private visit note',
})
const ANSWER = `DAILY OVERVIEW
Five appointments.
OPERATIONAL OBSERVATIONS
Even workload.
ITEMS REQUIRING ATTENTION
One overdue.
RECOMMENDATIONS
1. Call the patient.
2) Review <script>alert(1)</script>`

const daily = (appointments: object[], answer = ANSWER) =>
  runWorkflow(loadWorkflow('daily-report.json'), 'Schedule Trigger', {
    table: (name) => ({ appointments, patients, profiles })[name] as never,
    ai: () => answer,
  })
const report = (run: ReturnType<typeof daily>) => run.output('Build HTML Report')[0].json as Record<string, never> & { report_html: string; ai_analysis: string }

describe('daily report workflow', () => {
  it('sorts appointments by status and time', () => {
    const run = daily([visit('scheduled', 2), visit('scheduled', -1), visit('missed', -3), visit('completed', -2), visit('cancelled', 1), visit('scheduled', 20)])
    expect(run.output('Classify Appointments').map((i) => i.json.follow_up_category)).toEqual(['upcoming', 'overdue', 'missed', 'completed', 'cancelled', 'future'])
    expect(report(run)).toMatchObject({
      total_appointments: 6,
      appointment_categories: { upcoming: 1, overdue: 1, missed: 1, completed: 1, cancelled: 1, other: 1 },
    })
  })

  it('counts work per active employee, the rest as unassigned', () => {
    const run = daily([visit('scheduled', 1), visit('scheduled', 1), visit('scheduled', 1, 'e2'), visit('scheduled', 1, null)])
    expect(report(run).employee_workload).toEqual({ 'Nadia Cole': 2, Unassigned: 2 })
  })

  it('sends DeepSeek codes and figures, not names, contact details or notes', () => {
    const { prompt } = daily([visit('scheduled', -1), visit('missed', -2, 'e1', 'p2')])
    expect(prompt).toContain('CC-0101')
    expect(prompt).toContain('"overdue":1')
    expect(prompt).toContain('Do not provide medical advice')
    expect(prompt).not.toMatch(/Arthur|Quill|Beatrice|Vance|arthur@|555-0110|Private/)
  })

  it('puts the analysis into the report, with any HTML made harmless', () => {
    const { report_html, ai_analysis } = report(daily([visit('scheduled', -1)]))
    expect(ai_analysis).toBe(ANSWER)
    expect(report_html).toContain('Even workload.')
    expect(report_html).toContain('>Call the patient.</li>')
    expect(report_html).toContain('&lt;script&gt;')
    expect(report_html).not.toContain('<script>')
  })

  it.each([['an empty answer', ''], ['an answer in another format', 'Sorry, I cannot help with that.']])('still reports the figures after %s', (_, answer) => {
    const run = daily([visit('scheduled', -1)], answer)
    expect(report(run).report_html).toContain('No additional information.')
    expect(run.requests).toHaveLength(2)
  })

  it('posts the figures to Discord, and an alert only when something is overdue or missed', () => {
    const calm = daily([visit('scheduled', 1)])
    expect(calm.requests.map((r) => r.node)).toEqual(['Send Discord Notification'])
    expect(calm.requests[0].content).toContain('No overdue or missed appointments identified')

    const late = daily([visit('scheduled', -1), visit('missed', -2)])
    expect(late.requests.map((r) => r.node).sort()).toEqual(['Send Attention Alert', 'Send Discord Notification'])
    const alert = late.requests.find((r) => r.node === 'Send Attention Alert')!.content
    expect(alert).toContain('Overdue appointments: 1')
    expect(alert).toContain('Missed appointments: 1')
    for (const r of late.requests) expect(r.content).not.toMatch(/Quill|Vance|CC-01/)
  })

  it('reads each table once, whatever the number of appointments', () => {
    const run = daily(Array.from({ length: 30 }, () => visit('scheduled', 1)))
    expect(run.queries).toEqual({ 'Get Appointments': 1, 'Get Patients': 1, 'Get Employees': 1 })
  })
})

describe('workflow files', () => {
  it.each(['daily-report.json', 'reminders.json'])('%s holds no keys, webhooks or project addresses', (file) => {
    const text = JSON.stringify(loadWorkflow(file))
    expect(text).not.toMatch(/eyJ[\w-]{10}|sb_secret_|sk-\w{10}|webhooks\/\d|[a-z]{20}\.supabase\.co|"credentials"/)
  })
})
