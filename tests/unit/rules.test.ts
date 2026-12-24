import { describe, expect, it } from 'vitest'
import { MANAGEMENT_ROLES, canAccess, isRole } from '@/auth/roles'
import { navItems } from '@/config/navigation'
import { parseAppointmentAttention } from '@/lib/appointments'
import { validateSchedule } from '@/lib/appointmentScheduling'
import { buildPatch, canReopen, quickStatusActions, type AppointmentDetail } from '@/lib/appointmentUpdates'
import { formatUnreadCount, keysetFilter, notificationLink } from '@/lib/notifications'
import { buildSearchFilters, parseCoordinatorParam } from '@/lib/patients'
import { validateRegistration } from '@/lib/patientRegistration'
import { emptyTaskValues, validateTask } from '@/lib/taskCreation'
import { quickTaskActions } from '@/lib/taskUpdates'
import { taskDueState } from '@/lib/tasks'

const ID = '7d1b0c52-1c51-4d4f-9a1e-0f3a5a2f7c11'
const now = new Date('2026-12-25T04:00:00Z') // noon in Manila

describe('roles', () => {
  it('open management pages to owners and managers only', () => {
    expect(navItems.filter((i) => !canAccess('employee', i.roles)).map((i) => i.label)).toEqual(['Employees', 'Reports'])
    expect(navItems.every((i) => canAccess('owner', i.roles) && canAccess('manager', i.roles))).toBe(true)
    expect(canAccess(null)).toBe(false)
    expect(canAccess(null, MANAGEMENT_ROLES)).toBe(false)
    expect(isRole('admin')).toBe(false)
  })

  it('offer employees only the actions they may use', () => {
    expect(quickStatusActions(false, 'scheduled')).toEqual(['completed', 'missed'])
    expect(quickStatusActions(true, 'completed')).toEqual([])
    expect([canReopen(true, 'missed'), canReopen(false, 'missed')]).toEqual([true, false])
    expect(quickTaskActions(false, 'pending').map((a) => a.status)).toEqual(['in_progress', 'completed'])
    expect(quickTaskActions(true, 'pending').map((a) => a.status)).toContain('cancelled')
    expect(quickTaskActions(false, 'cancelled')).toEqual([])
    expect([parseAppointmentAttention('unassigned', false), parseAppointmentAttention('unassigned', true)]).toEqual(['', 'unassigned'])
  })
})

describe('search', () => {
  it('needs every word, and at most five', () => {
    expect(buildSearchFilters('  john   smi ')).toHaveLength(2)
    expect(buildSearchFilters('a b c d e f g')).toHaveLength(5)
    expect(buildSearchFilters('   ')).toEqual([])
  })

  it('treats special characters as text', () => {
    expect(buildSearchFilters('50%_')[0]).toContain('"%50\\\\%\\\\_%"')
    expect(buildSearchFilters('x",id.eq.1')[0]).toContain('\\"')
  })

  it('ignores ids and cursors that are not real', () => {
    expect([parseCoordinatorParam('none'), parseCoordinatorParam(ID), parseCoordinatorParam('1 or 1=1')]).toEqual(['none', ID, ''])
    expect(keysetFilter('2026-12-24T19:18:56.807124+00:00', ID)).toContain('.807124+00:00')
    expect(() => keysetFilter('2026-12-24T19:18:56Z', 'x),or(id.gt.0')).toThrow()
  })
})

describe('forms', () => {
  const visit = { patientId: ID, employeeId: '', appointmentType: 'Visit', date: '2026-12-25', time: '12:01', notes: '' }

  it('an appointment must lie in the future, in Manila time', () => {
    expect(validateSchedule(visit, now)).toEqual({})
    expect(validateSchedule({ ...visit, time: '12:00' }, now).time).toMatch(/future/)
    expect(Object.keys(validateSchedule({ ...visit, patientId: '', appointmentType: ' ', date: '' }, now))).toEqual(['patientId', 'appointmentType', 'date'])
    expect(validateSchedule({ ...visit, notes: 'x'.repeat(2001) }, now).notes).toMatch(/2000/)
  })

  it('a task needs a title, and a due date and time together', () => {
    expect(validateTask({ ...emptyTaskValues, title: 'Call' }, now)).toEqual({})
    expect(validateTask(emptyTaskValues, now).title).toBeDefined()
    expect(validateTask({ ...emptyTaskValues, title: 'Call', dueDate: '2026-12-26' }, now).dueTime).toBeDefined()
    expect(validateTask({ ...emptyTaskValues, title: 'Call', dueDate: '2026-12-24', dueTime: '10:00' }, now).dueTime).toMatch(/future/)
  })

  it('a registration checks names, email and dates', () => {
    const values = { firstName: 'Ann', lastName: 'Lee', dateOfBirth: '', contactNumber: '', email: '', enrollmentDate: '', notes: '', conditionIds: [], coordinatorId: '' }
    expect(validateRegistration(values)).toEqual({})
    expect(Object.keys(validateRegistration({ ...values, firstName: ' ', email: 'a@b', dateOfBirth: '2999-01-01' })).sort()).toEqual(['dateOfBirth', 'email', 'firstName'])
  })

  it('an edit sends only what changed, and never management fields for an employee', () => {
    const saved: AppointmentDetail = { id: ID, patient: null, type: 'Visit', date: '2026-12-26T02:00:00Z', status: 'scheduled', notes: null, employeeId: ID, employeeName: 'Nadia' }
    const form = { appointmentType: 'Visit', employeeId: ID, date: '2026-12-26', time: '10:00', notes: '' }
    expect(buildPatch(saved, form, { isManagement: true, reopen: false })).toEqual({})
    const changed = { ...form, appointmentType: 'Call', employeeId: '', time: '11:00', notes: 'Hi' }
    expect(buildPatch(saved, changed, { isManagement: true, reopen: false })).toEqual({ notes: 'Hi', appointment_type: 'Call', assigned_employee_id: null, appointment_date: '2026-12-26T03:00:00.000Z' })
    expect(buildPatch(saved, changed, { isManagement: false, reopen: false })).toEqual({ notes: 'Hi' })
  })
})

it('a closed task is never overdue', () => {
  const past = '2026-12-24T00:00:00Z'
  expect(['pending', 'in_progress', 'completed', 'cancelled'].map((s) => taskDueState(s, past, now))).toEqual(['overdue', 'overdue', 'completed', 'cancelled'])
  expect(taskDueState('pending', null, now)).toBe('no_due_date')
})

it('notifications link only to known records', () => {
  expect(notificationLink({ entityType: 'task', entityId: ID })).toBe(`/tasks?open=${ID}`)
  expect(notificationLink({ entityType: 'patient', entityId: ID })).toBeNull()
  expect(notificationLink({ entityType: 'task', entityId: '../x' })).toBeNull()
  expect([formatUnreadCount(99), formatUnreadCount(100)]).toEqual(['99', '99+'])
})
