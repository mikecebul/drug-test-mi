'use client'

import { useAuth, useDocumentInfo } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { Admin, Payment } from '@/payload-types'
import { ShadcnWrapper } from '@/components/ShadcnWrapper'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { canCorrect } from './correction'
import { correctPaymentAction } from './correctPaymentAction'

export default function CorrectPayment() {
  const router = useRouter()
  const { user } = useAuth<Admin>()
  const { data, initialData } = useDocumentInfo()
  const payment = (data ?? initialData) as Payment | undefined
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  if (user?.role !== 'superAdmin' || !payment?.id || !canCorrect(payment)) return null

  const value = Number(amount)
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && value !== payment.amount && reason.trim().length > 0
  function save(original: Payment) {
    if (
      !valid ||
      pending ||
      !window.confirm(
        `Change the recorded ${original.method} payment from $${original.amount.toFixed(2)} to $${value.toFixed(2)}? This updates balances and preserves the original as voided.`,
      )
    )
      return
    setError('')
    start(async () => {
      try {
        const result = await correctPaymentAction({
          id: original.id,
          updatedAt: original.updatedAt,
          amount: value,
          reason,
        })
        if (result.id === original.id) window.location.reload()
        else if (result.id) router.replace('/admin/collections/payments/' + result.id)
        else setError(result.error || 'Refresh and check the payment.')
      } catch {
        setError('Unable to confirm the change. Refresh and check the payment.')
      }
    })
  }
  return (
    <ShadcnWrapper className="mb-6">
      {!open ? (
        <Button type="button" onClick={() => setOpen(true)}>
          Correct payment
        </Button>
      ) : (
        <section className="bg-card text-card-foreground grid gap-4 rounded-lg border p-4" aria-label="Correct payment">
          <div>
            <strong>
              Correct ${payment.amount.toFixed(2)} {payment.method} payment
            </strong>
            <p>
              ${((payment.appliedAmount ?? 0) + (payment.reservedForBookingAmount ?? 0)).toFixed(2)} applied · $
              {(payment.creditAmount ?? 0).toFixed(2)} credited
            </p>
          </div>
          <Field>
            <FieldLabel htmlFor="actual-payment">Amount actually received ($)</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <Input
                className="min-w-32 flex-1"
                id="actual-payment"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                disabled={pending}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Button type="button" variant="outline" disabled={pending} onClick={() => setAmount('0')}>
                Nothing received
              </Button>
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="payment-reason">Reason for correction</FieldLabel>
            <Input
              id="payment-reason"
              maxLength={240}
              disabled={pending}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <p className="text-sm">
            The corrected amount goes to originally linked tests, then the booking. Any excess becomes credit. This
            changes records only and sends no refund or receipt.
          </p>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!valid || pending} onClick={() => save(payment)}>
              {pending ? 'Saving…' : valid && value === 0 ? 'Void payment' : 'Save correction'}
            </Button>
            <Button type="button" disabled={pending} variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </section>
      )}
    </ShadcnWrapper>
  )
}
