import { expect, test, vi } from 'vitest'

const { find, findByID } = vi.hoisted(() => ({ find: vi.fn(), findByID: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    auth: async () => ({ user: { collection: 'admins' } }),
    find,
    findByID,
  }),
}))

import { getBookingRegistrationDefaults, getTodaysCollectionBookings } from './actions'

const employer = { id: 'employer', name: 'LCEMS (Lake Charlevoix EMS)', preferredTestType: '17-panel-instant' }
const booking = { id: 'booking', type: 'lcems-drug-test-booking', attendeeName: 'Test Attendee' }

function setup(record = {}, employers = [employer]) {
  const appointment = { ...booking, ...record }
  findByID.mockResolvedValue(appointment)
  find.mockImplementation(async ({ collection }) => ({
    docs: collection === 'bookings' ? [appointment] : collection === 'employers' ? employers : [],
  }))
}

test('LCEMS registration and schedule use the employer and its current preference without a test answer', async () => {
  setup()
  expect(await getBookingRegistrationDefaults(booking.id)).toMatchObject({ employerId: employer.id })
  expect(await getTodaysCollectionBookings()).toMatchObject([
    {
      referral: { id: employer.id, type: 'Employer' },
      bookingTestType: { value: employer.preferredTestType },
      testType: { value: employer.preferredTestType },
    },
  ])
})

test('event ID works without the slug and a scheduled test wins over the employer preference', async () => {
  setup({ type: 'calcom-booking', eventTypeId: 3714010, scheduledTestType: '11-panel-lab' })
  expect(await getTodaysCollectionBookings()).toMatchObject([
    {
      referralTestType: { value: employer.preferredTestType },
      testType: { value: '11-panel-lab' },
    },
  ])
})

test('a title alone, an existing client or ambiguous employers cannot preselect recipients', async () => {
  setup({ type: 'drug-test', title: 'LCEMS - Drug Test Booking' })
  expect((await getBookingRegistrationDefaults(booking.id)).employerId).toBeUndefined()
  setup({ relatedClient: 'client' })
  expect((await getBookingRegistrationDefaults(booking.id)).employerId).toBeUndefined()
  setup({}, [employer, { ...employer, id: 'other' }])
  expect((await getBookingRegistrationDefaults(booking.id)).employerId).toBeUndefined()
})

test('after registration the linked referral controls the default, including a staff correction', async () => {
  for (const referral of [
    employer,
    { ...employer, id: 'other', name: 'Other employer', preferredTestType: '11-panel-lab' },
  ]) {
    setup({
      relatedClient: { id: 'client', referralType: 'employer', referral: { relationTo: 'employers', value: referral } },
    })
    const [appointment] = await getTodaysCollectionBookings()
    expect(appointment.referral?.id).toBe(referral.id)
    expect(appointment.testType?.value).toBe(referral.preferredTestType)
    expect(appointment.bookingTestType?.value).toBe(referral === employer ? employer.preferredTestType : undefined)
  }
})
