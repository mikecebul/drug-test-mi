import type { PayloadRequest } from 'payload'
import type { DrugTest } from '@/payload-types'
import { canCorrect, type Correction } from '../correction'
import { normalizeMoney as money, readRelationshipId as id } from './applyPayment'
import { syncClientMoneyOwed } from '@/collections/DrugTests/hooks/syncClientBalance'

export class CorrectionError extends Error {}

function check(
  ok: unknown,
  message = 'The payment and linked records disagree. Review them before correcting.',
): asserts ok {
  if (!ok) throw new CorrectionError(message)
}

function status(paid: number, due: number) {
  return paid >= due ? 'paid' : paid > 0 ? 'partial' : 'unpaid'
}

export async function correctPayment(req: PayloadRequest, input: Correction, adminId: string) {
  check(await req.transactionID, 'Payment corrections require a database transaction.')
  check(
    Number.isSafeInteger(Math.round(input.amount * 100)) &&
      input.amount >= 0 &&
      money(input.amount) === input.amount &&
      typeof input.reason === 'string' &&
      input.reason.trim() &&
      input.reason.length <= 240,
    'Enter a nonnegative amount in dollars and cents and a reason.',
  )
  const { payload } = req
  const options = { req, depth: 0, overrideAccess: true }
  const p = await payload.findByID({ ...options, collection: 'payments', id: input.id })
  const clientId = id(p.relatedClient)
  check(
    clientId && canCorrect(p) && p.updatedAt === input.updatedAt,
    'Payment changed or cannot be corrected. Refresh and check its status.',
  )
  check(p.amount > 0 && p.amount !== input.amount, 'Enter a different amount.')
  const reserved = p.reservedForBookingAmount ?? 0
  const credit = p.creditAmount ?? 0
  const applied = money((p.allocations ?? []).reduce((sum, a) => sum + a.amount, 0))
  check(
    applied === (p.appliedAmount ?? 0) &&
      reserved >= 0 &&
      credit >= 0 &&
      money(applied + reserved + credit) === p.amount,
  )
  const client = await payload.findByID({ ...options, collection: 'clients', id: clientId })
  let remaining = input.amount
  const seen = new Set<string>()
  // Preserve the original allocation order. Never move money to unrelated or later tests.
  function allocate(previous: number, paid: number, due: number) {
    check(paid >= previous && previous >= 0 && due >= paid)
    const next = Math.min(remaining, input.amount < p.amount ? previous : money(previous + due - paid))
    remaining = money(remaining - next)
    return next
  }
  async function adjustTest(test: DrugTest, previous: number, bookingAmount?: number) {
    const snapshot = test.payment
    check(
      !seen.has(test.id) &&
        id(test.relatedClient) === clientId &&
        snapshot &&
        !snapshot.referralInvoice &&
        snapshot.status !== 'invoiced' &&
        !snapshot.confirmationFeeDue,
    )
    seen.add(test.id)
    const paid = snapshot.amountPaid ?? 0
    const due = snapshot.amountDue ?? 0
    check(paid >= previous && money(due - paid) === snapshot.balanceDue)
    const next = bookingAmount ?? allocate(previous, paid, due)
    const amountPaid = money(paid - previous + next)
    check(amountPaid >= 0 && amountPaid <= due)
    if (next !== previous) {
      await payload.update({
        ...options,
        collection: 'drug-tests',
        id: test.id,
        context: { skipTestResultComputation: true, skipClientBalanceSync: true },
        data: {
          payment: {
            ...snapshot,
            amountPaid,
            balanceDue: money(due - amountPaid),
            status: status(amountPaid, due),
            ...(amountPaid === 0 ? { method: 'unknown' as const, lastPaymentAt: null } : {}),
          },
        },
      })
    }
    return next
  }
  const allocations: { drugTest: string; amount: number }[] = []
  for (const a of p.allocations ?? []) {
    const testId = id(a.drugTest)
    check(testId && a.amount > 0)
    const test = await payload.findByID({ ...options, collection: 'drug-tests', id: testId })
    const amount = await adjustTest(test, a.amount)
    if (amount) allocations.push({ drugTest: testId, amount })
  }
  const bookingId = id(p.relatedBooking)
  check(!reserved || bookingId)
  let reservedForBookingAmount = 0
  if (bookingId) {
    const booking = await payload.findByID({ ...options, collection: 'bookings', id: bookingId })
    const snapshot = booking.payment
    check(snapshot && id(booking.relatedClient) === clientId)
    const paid = snapshot.amountPaid ?? 0
    const due = snapshot.amountDue ?? 0
    reservedForBookingAmount = allocate(reserved, paid, due)
    if (reservedForBookingAmount !== reserved) {
      const { docs } = await payload.find({
        ...options,
        collection: 'drug-tests',
        where: { sourceBooking: { equals: bookingId } },
        limit: 2,
      })
      const linked = id(booking.sampleCollection?.drugTest)
      check(
        docs.length <= 1 &&
          (!linked || linked === docs[0]?.id) &&
          (booking.sampleCollection?.status !== 'collected' || docs.length === 1),
      )
      if (docs[0]) await adjustTest(docs[0], reserved, reservedForBookingAmount)
      const amountPaid = money(paid - reserved + reservedForBookingAmount)
      await payload.update({
        ...options,
        collection: 'bookings',
        id: bookingId,
        data: {
          payment: {
            ...snapshot,
            amountPaid,
            status: status(amountPaid, due),
            ...(amountPaid === 0 ? { method: 'not-paid' as const, collectedAt: null } : {}),
            workflowOperationId: crypto.randomUUID(),
            workflowOperationType: 'undo-payment',
          },
        },
      })
    }
  }
  const creditBalance = money((client.creditBalance ?? 0) - credit + remaining)
  check(creditBalance >= 0, 'Credit from this payment has already been used. Restore the credit first.')
  if (remaining !== credit)
    await payload.update({ ...options, collection: 'clients', id: clientId, data: { creditBalance } })
  await syncClientMoneyOwed(req, clientId)
  const replacement = input.amount
    ? await payload.create({
        ...options,
        collection: 'payments',
        data: {
          relatedClient: clientId,
          relatedBooking: bookingId,
          relatedDrugTest: id(p.relatedDrugTest),
          status: 'posted',
          method: p.method,
          source: p.source,
          amount: input.amount,
          collectedAt: p.collectedAt ?? p.createdAt,
          appliedAmount: money(input.amount - reservedForBookingAmount - remaining),
          reservedForBookingAmount,
          creditAmount: remaining,
          allocations,
        },
      })
    : null
  await payload.update({
    ...options,
    collection: 'payments',
    id: p.id,
    data: {
      status: 'voided',
      voidedAt: new Date().toISOString(),
      voidReason: `Corrected by ${adminId}. ${input.reason.trim()}${replacement ? ' Replacement ' + replacement.id : ''}`,
    },
  })
  return replacement?.id ?? p.id
}
