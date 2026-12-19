import type { Payment } from '@/payload-types'

export function canCorrect(payment: Payment) {
  return (
    payment.status === 'posted' &&
    payment.relatedClient &&
    (payment.method === 'cash' || payment.method === 'check') &&
    ['guided-workflow', 'test-tracker', 'manual'].includes(payment.source) &&
    !payment.relatedReferralInvoice &&
    !payment.stripePaymentIntentId &&
    !payment.stripeCheckoutSessionId &&
    !payment.stripeInvoiceId &&
    !payment.stripeTerminalReaderId &&
    !payment.bundledCheckout?.requestId &&
    !payment.refundedAmount &&
    !payment.pendingRefundAmount
  )
}

export type Correction = { id: string; updatedAt: string; amount: number; reason: string }
