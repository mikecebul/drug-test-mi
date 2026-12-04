const phoneKeys = new Set(['phone', 'phonenumber', 'attendeephone', 'attendeephonenumber', 'mobile', 'mobilenumber'])
const reminderKeys = new Set(['smsremindernumber', 'smsnumber'])

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function normalizePhone(value: unknown): string {
  if (typeof value !== 'string' || !/^\s*\+?[\d().\s-]+$/.test(value)) return ''
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10) return digits
  return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : ''
}

function readFieldValue(value: unknown): string {
  const fieldValue = asRecord(value)?.value ?? value
  return normalizePhone(asRecord(fieldValue)?.value ?? fieldValue)
}

function phoneFromFields(input: unknown, keys: Set<string>): string {
  for (const [key, value] of Object.entries(asRecord(input) ?? {})) {
    const label = asRecord(value)?.label
    const normalizedKey = key.replace(/[^a-z]/gi, '').toLowerCase()
    const normalizedLabel = typeof label === 'string' ? label.replace(/[^a-z]/gi, '').toLowerCase() : ''
    if (!keys.has(normalizedKey) && !keys.has(normalizedLabel)) continue
    const phone = readFieldValue(value)
    if (phone) return phone
  }
  return ''
}

export function getCalcomPayloadPhone(payload: unknown): string {
  const data = asRecord(payload)
  if (!data) return ''

  const fieldGroups = [data.responses, data.customInputs, data.bookingFieldsResponses, data]
  const attendee = asRecord(Array.isArray(data.attendees) ? data.attendees[0] : undefined)

  return (
    fieldGroups.map((fields) => phoneFromFields(fields, phoneKeys)).find(Boolean) ||
    normalizePhone(attendee?.phoneNumber) ||
    fieldGroups.map((fields) => phoneFromFields(fields, reminderKeys)).find(Boolean) ||
    ''
  )
}

export function getCalcomBookingPhone(booking: { customInputs?: unknown; webhookData?: unknown }): string {
  const payload = asRecord(booking.webhookData)?.payload
  return (
    getCalcomPayloadPhone(payload) ||
    readFieldValue(asRecord(booking.customInputs)?.attendeePhoneNumber) ||
    phoneFromFields(booking.customInputs, phoneKeys) ||
    phoneFromFields(booking.customInputs, reminderKeys)
  )
}
