import { PASSWORD, hours, mail, ok, serviceClient } from './client'

/** Invented people. Tests that change data create their own records, so these stay as they are. */
export const PEOPLE = {
  olivia: { name: 'Olivia Hart', role: 'owner', active: true },
  marcus: { name: 'Marcus Bell', role: 'manager', active: true },
  nadia: { name: 'Nadia Cole', role: 'employee', active: true },
  theo: { name: 'Theo Lang', role: 'employee', active: true },
  dana: { name: 'Dana Frost', role: 'employee', active: false },
} as const

/** Patients by coordinator. */
export const PATIENTS = {
  nadia: ['Arthur Quill', 'Beatrice Vance', 'Calvin Marsh'],
  theo: ['Delia Frame', 'Edmund Royce'],
  dana: ['Flora Kemp'],
  nobody: ['Gordon Ames'],
} as const

/** Creates a sign-in and its profile. Returns the id. */
export async function createPerson(key: string, name: string, role: string, active = true): Promise<string> {
  const db = serviceClient()
  const { data, error } = await db.auth.admin.createUser({ email: mail(key), password: PASSWORD, email_confirm: true })
  if (error) throw error
  await ok(db.from('profiles').insert({ id: data.user.id, full_name: name, email: mail(key), role, is_active: active }).select())
  return data.user.id
}

export default async function seed() {
  const db = serviceClient()
  // The last record below: present means the data is complete.
  if ((await ok(db.from('tasks').select('id').eq('title', 'Call Gordon Ames'))).length > 0) return

  const ids: Record<string, string> = {}
  for (const [key, p] of Object.entries(PEOPLE)) ids[key] = await createPerson(key, p.name, p.role, p.active)

  const conditions = await ok(
    db.from('conditions').insert([{ condition_name: 'Asthma' }, { condition_name: 'Hypertension' }]).select('id')
  )

  let n = 0
  for (const [coordinator, names] of Object.entries(PATIENTS)) {
    for (const full of names) {
      const [first_name, last_name] = full.split(' ')
      const [patient] = await ok(
        db.from('patients').insert({ patient_code: `CC-0${101 + n}`, first_name, last_name, contact_number: `555-01${10 + n}` }).select('id')
      )
      await ok(db.from('patient_conditions').insert({ patient_id: patient.id, condition_id: conditions[n % 2].id }).select())
      const employee = ids[coordinator] ?? null
      if (employee) {
        await ok(db.from('patient_assignments').insert({ patient_id: patient.id, employee_id: employee, assigned_by: ids.marcus }).select())
      }
      await ok(
        db.from('appointments').insert([
          { patient_id: patient.id, assigned_employee_id: employee, appointment_date: hours(72 + n), appointment_type: 'Follow-up', status: 'scheduled' },
          { patient_id: patient.id, assigned_employee_id: employee, appointment_date: hours(-48 - n), appointment_type: 'Phone check-in', status: 'completed' },
        ]).select()
      )
      await ok(
        db.from('tasks').insert({ patient_id: patient.id, assigned_to: employee, created_by: ids.marcus, title: `Call ${full}`, due_date: hours(96 + n) }).select()
      )
      n += 1
    }
  }
}
