'use server'

import config from '@payload-config'
import { getPayload } from 'payload'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import type { Where } from 'payload'
import { readRelationshipId } from './services/applyPayment'
import { canCorrect, type PaymentTarget, type PaymentSummary, type Correction } from './correction'
import { CorrectionError, correctPayment } from './services/correctPayment'
import { withPayloadTransaction } from './services/withPayloadTransaction'

export async function correctPaymentAction(input: Correction) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (user?.collection !== 'admins' || user.role !== 'superAdmin') return { error: 'Super admin access required.' }
  let id: string
  try {
    id = await withPayloadTransaction(payload, (req) => correctPayment(req, input, user.id))
  } catch (error) {
    return {
      error:
        error instanceof CorrectionError
          ? error.message
          : 'Could not confirm the correction. Refresh and check the payment.',
    }
  }
  revalidatePath('/admin', 'layout')
  revalidatePath('/dashboard', 'layout')
  return { id }
}

// Resolve from the saved record, never from the editable client or booking fields.
export async function findCorrections(target: PaymentTarget): Promise<PaymentSummary[]> {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (user?.collection !== 'admins' || user.role !== 'superAdmin') throw new Error('Super admin access required.')
  if (typeof target.id !== 'string' || !/^[a-f0-9]{24}$/i.test(target.id)) throw new Error('Invalid record.')
  const options = { depth: 0, overrideAccess: false, user }
  let where: Where
  if (target.collection === 'drug-tests') {
    const test = await payload.findByID({
      ...options,
      collection: 'drug-tests',
      id: target.id,
      select: { relatedClient: true, sourceBooking: true },
    })
    const clientId = readRelationshipId(test.relatedClient)
    if (!clientId || (target.clientId && clientId !== target.clientId)) return []
    const bookingId = readRelationshipId(test.sourceBooking)
    const links: Where[] = [
      { relatedDrugTest: { equals: target.id } },
      { 'allocations.drugTest': { equals: target.id } },
    ]
    if (bookingId)
      links.push({
        and: [{ relatedBooking: { equals: bookingId } }, { reservedForBookingAmount: { greater_than: 0 } }],
      })
    where = { and: [{ relatedClient: { equals: clientId } }, { or: links }] }
  } else if (target.collection === 'payments' && typeof target.clientId === 'string' && target.clientId) {
    where = { and: [{ id: { equals: target.id } }, { relatedClient: { equals: target.clientId } }] }
  } else throw new Error('Invalid payment target.')
  const result = await payload.find({
    ...options,
    collection: 'payments',
    pagination: false,
    sort: '-collectedAt',
    where: { and: [where, { status: { equals: 'posted' } }, { method: { in: ['cash', 'check'] } }] },
  })
  return result.docs.filter(canCorrect).map((payment) => ({
    id: payment.id,
    updatedAt: payment.updatedAt,
    createdAt: payment.createdAt,
    collectedAt: payment.collectedAt,
    amount: payment.amount,
    method: payment.method,
    appliedAmount: payment.appliedAmount,
    reservedForBookingAmount: payment.reservedForBookingAmount,
    creditAmount: payment.creditAmount,
    shared: (payment.allocations?.length ?? 0) + Number((payment.reservedForBookingAmount ?? 0) > 0) > 1,
  }))
}
