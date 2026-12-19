import type { PayloadRequest } from 'payload'
import { expect, test, vi } from 'vitest'
import { correctPayment } from './correctPayment'

const input = { id: 'original', amount: 0, updatedAt: 'version-1', reason: 'Cash never received' }
function fixture(overrides = {}) {
  const payment = { amountDue: 35, amountPaid: 35, balanceDue: 0, status: 'paid', method: 'cash' }
  const test = { id: 'test', relatedClient: 'client', payment }
  const records = {
    payments: {
      ...input,
      amount: 70,
      method: 'cash',
      source: 'guided-workflow',
      status: 'posted',
      relatedClient: 'client',
      relatedBooking: 'booking',
      reservedForBookingAmount: 35,
      creditAmount: 35,
      ...overrides,
    },
    clients: { creditBalance: 35 },
    bookings: { relatedClient: 'client', payment, sampleCollection: { status: 'collected', drugTest: 'test' } },
    'drug-tests': test,
  }
  const payload = {
    findByID: vi.fn(async ({ collection }: { collection: keyof typeof records }) => records[collection]),
    find: vi.fn(async ({ where }) => ({
      docs: where.sourceBooking ? [test] : [test, { payment: { balanceDue: 35 } }],
    })),
    update: vi.fn(async ({ collection, data, req }) => {
      expect(req.transactionID).toBe('transaction')
      Object.assign(records[collection as keyof typeof records], data)
    }),
    create: vi.fn(async (_args: unknown) => ({ id: 'replacement' })),
  }
  const req = { payload, transactionID: 'transaction' } as unknown as PayloadRequest
  return { req, records, payload }
}

test('nothing received reopens a collected booking and test, removes credit, and keeps the other test due', async () => {
  const { req, records, payload } = fixture()
  await correctPayment(req, input, 'operator')
  expect(records.clients).toMatchObject({ moneyOwed: 70, creditBalance: 0 })
  expect(records.bookings.payment).toMatchObject({ status: 'unpaid', amountPaid: 0, method: 'not-paid' })
  expect(records['drug-tests'].payment).toMatchObject({ status: 'unpaid', balanceDue: 35, amountPaid: 0 })
  expect(records.payments).toMatchObject({
    status: 'voided',
    amount: 70,
    voidReason: expect.stringContaining('operator'),
  })
  expect(payload.create).not.toHaveBeenCalled()
  await expect(correctPayment(req, input, 'operator')).rejects.toThrow(/changed/)
})

test('replaces an allocated check with the actual amount and preserves unrelated credit', async () => {
  const { req, records, payload } = fixture({
    method: 'check',
    relatedBooking: null,
    reservedForBookingAmount: 0,
    amount: 35,
    creditAmount: 0,
    appliedAmount: 35,
    allocations: [{ drugTest: 'test', amount: 35 }],
  })
  await correctPayment(req, { ...input, amount: 10.25 }, 'operator')
  expect(records.clients).toMatchObject({ moneyOwed: 59.75, creditBalance: 35 })
  expect(records['drug-tests'].payment).toMatchObject({ amountPaid: 10.25, status: 'partial' })
  expect(payload.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        amount: 10.25,
        method: 'check',
        allocations: [{ drugTest: 'test', amount: 10.25 }],
        creditAmount: 0,
      }),
    }),
  )
  expect(records.payments).toMatchObject({ voidReason: expect.stringContaining('replacement') })
})

test.each([
  { status: 'voided' },
  { method: 'stripe' },
  { stripePaymentIntentId: 'intent' },
  { relatedReferralInvoice: 'invoice' },
  { updatedAt: 'version-2' },
  { amount: 60 },
])('blocks unsupported or stale records %o', async (overrides) => {
  const { req, payload } = fixture(overrides)
  await expect(correctPayment(req, input, 'operator')).rejects.toThrow()
  expect(payload.update).not.toHaveBeenCalled()
})
test('fails closed without a transaction or when credit was consumed', async () => {
  const { req, records } = fixture()
  req.transactionID = undefined
  await expect(correctPayment(req, input, 'operator')).rejects.toThrow(/transaction/)
  req.transactionID = 'transaction'
  records.clients.creditBalance = 10
  await expect(correctPayment(req, input, 'operator')).rejects.toThrow(/already been used/)
})
