import { describe, expect, test } from 'vitest'
import { getCalcomBookingPhone, getCalcomPayloadPhone } from './calcom-booking-phone'

describe('Cal.com booking phone', () => {
  test('reads a phone response even when saved custom inputs do not contain it', () => {
    expect(
      getCalcomBookingPhone({
        customInputs: { notes: '2415550111' },
        webhookData: {
          payload: {
            responses: { attendeePhoneNumber: { label: 'Phone Number', value: '+1 (231) 555-0102' } },
          },
        },
      }),
    ).toBe('2315550102')
  })

  test('prefers the booking phone over the SMS reminder value', () => {
    expect(
      getCalcomPayloadPhone({
        responses: { smsReminderNumber: { value: '+1 2315550103' } },
        attendees: [{ phoneNumber: '+1 2315550102' }],
      }),
    ).toBe('2315550102')
    expect(getCalcomPayloadPhone({ responses: { smsReminderNumber: { value: '+1 2315550103' } } })).toBe('2315550103')
  })

  test('reads saved legacy phone fields after sparse webhooks', () => {
    expect(
      getCalcomBookingPhone({
        customInputs: { oldCustomId: { label: 'Phone Number', value: '231.555.0102' } },
        webhookData: { payload: { paymentId: 'example-payment' } },
      }),
    ).toBe('2315550102')
  })

  test('does not use unrelated digits, invalid numbers, or a guest phone', () => {
    expect(
      getCalcomBookingPhone({
        customInputs: { accountNumber: '1234567890', phone: '123' },
        webhookData: {
          payload: {
            responses: { attendeePhoneNumber: { value: '+44 20 7946 0958' } },
            attendees: [{}, { phoneNumber: '+1 2315550102' }],
          },
        },
      }),
    ).toBe('')
  })
})
