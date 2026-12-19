'use client'

import { useAuth, useDocumentInfo } from '@payloadcms/ui'
import { Banknote, Check, FileCheck2, Info, ReceiptText, SlidersHorizontal, X } from 'lucide-react'
import { APP_TIMEZONE } from '@/lib/date-utils'
import { Textarea } from '@/components/ui/textarea'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { Admin, Payment } from '@/payload-types'
import { ShadcnWrapper } from '@/components/ShadcnWrapper'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { canCorrect, type PaymentSummary } from './correction'
import { correctPaymentAction } from './correctPaymentAction'

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: APP_TIMEZONE })

function CorrectionPreview({ payment, value }: { payment: PaymentSummary; value: number }) {
  const applied = (payment.appliedAmount ?? 0) + (payment.reservedForBookingAmount ?? 0)
  const rows: [string, number, number][] = [['Payment', payment.amount, value]]
  // Reductions retain the original allocations first. Increases depend on live balances.
  if (value < payment.amount) {
    rows.push(
      ['Applied', applied, Math.min(applied, value)],
      ['Credit added', payment.creditAmount ?? 0, Math.max(0, value - applied)],
    )
  }
  return (
    <div aria-live="polite" className="bg-muted rounded-lg p-3 text-sm">
      <div className="flex items-center gap-2 text-base font-semibold">
        <SlidersHorizontal className="size-4" aria-hidden />
        After correction
      </div>
      <table aria-label="Payment changes" className="w-full text-right tabular-nums">
        <thead className="text-muted-foreground">
          <tr>
            <th aria-label="Item" />
            <th scope="col" className="py-1 font-medium">
              Before
            </th>
            <th scope="col" className="font-medium">
              After
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, before, after]) => (
            <tr className="border-border border-t" key={label}>
              <th scope="row" className="py-1 text-left font-medium">
                {label}
              </th>
              <td>{currency.format(before)}</td>
              <td className="font-semibold">{currency.format(after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {value > payment.amount && (
        <p className="mt-2">
          Extra money goes to the original test balances, then the linked booking. Any remainder becomes credit.
        </p>
      )}
    </div>
  )
}

export default function CorrectPayment() {
  const { user } = useAuth<Admin>()
  const { data, initialData } = useDocumentInfo()
  const payment = (data ?? initialData) as Payment | undefined
  if (user?.role !== 'superAdmin' || !payment?.id || !canCorrect(payment)) return null
  return <CorrectionForm payment={payment} />
}

export function CorrectionForm({ payment, onClose }: { payment: PaymentSummary; onClose?: () => void }) {
  const router = useRouter()
  const [open, setOpen] = useState(!!onClose)
  const [choice, setChoice] = useState<'Nothing' | 'Other amount' | null>(null)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function close() {
    if (onClose) return onClose()
    setOpen(false)
    setChoice(null)
    setAmount('')
    setReason('')
    setError('')
  }
  const value = choice === 'Nothing' ? 0 : Number(amount)
  const amountError =
    choice !== 'Other amount' || !amount
      ? ''
      : !/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isSafeInteger(Math.round(value * 100))
        ? 'Enter dollars and cents, for example 35.00.'
        : value === 0
          ? 'Select Nothing to void the payment.'
          : value === payment.amount
            ? 'Enter a different amount.'
            : ''
  const ready = choice === 'Nothing' || (choice === 'Other amount' && !!amount && !amountError)
  const valid = ready && reason.trim().length > 0
  function save(original: PaymentSummary) {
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
        if (result.id && (onClose || result.id === original.id)) window.location.reload()
        else if (result.id) router.replace('/admin/collections/payments/' + result.id)
        else setError(result.error || 'Refresh and check the payment.')
      } catch {
        setError('Unable to confirm the change. Refresh and check the payment.')
      }
    })
  }
  return (
    <ShadcnWrapper className={onClose ? undefined : 'mb-6'}>
      {!open ? (
        <Button type="button" onClick={() => setOpen(true)}>
          Correct payment
        </Button>
      ) : (
        <section
          className="bg-card text-card-foreground border-border grid max-w-lg gap-4 rounded-xl border p-4 shadow-xs"
          aria-label="Correct payment"
        >
          <div>
            <div className="flex items-center justify-between pb-2">
              <div className="flex items-center gap-2 text-xl font-semibold tracking-tight">
                <ReceiptText className="size-5" aria-hidden />
                Correct payment
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mr-2"
                aria-label="Close correction"
                disabled={pending}
                onClick={close}
              >
                <X className="size-5" />
              </Button>
            </div>
            <div className="border-border flex flex-wrap items-center justify-between gap-2 border-y py-3 text-base">
              <div className="flex items-center gap-2">
                <Banknote className="text-muted-foreground size-5" aria-hidden />
                {payment.method === 'cash' ? 'Cash' : 'Check'} ·{' '}
                {date.format(new Date(payment.collectedAt ?? payment.createdAt))}
              </div>
              <strong className="tabular-nums">{currency.format(payment.amount)}</strong>
            </div>
          </div>
          {payment.shared && (
            <p className="bg-muted rounded-md p-3 text-sm">
              This payment covers multiple charges. Correct the total received across all charges.
            </p>
          )}
          <div role="group" aria-labelledby="payment-question" className="grid gap-2">
            <strong id="payment-question" className="text-base">
              What did you receive?
            </strong>
            <div className="border-input grid grid-cols-2 rounded-lg border">
              {(['Nothing', 'Other amount'] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={choice === option ? 'default' : 'ghost'}
                  className="h-auto min-h-11 gap-1 px-1 whitespace-normal has-[>svg]:px-1"
                  disabled={pending}
                  aria-pressed={choice === option}
                  onClick={() => {
                    setChoice(option)
                    setError('')
                  }}
                >
                  {choice === option && <Check aria-hidden />}
                  {option}
                </Button>
              ))}
            </div>
          </div>
          {choice === 'Other amount' && (
            <Field data-invalid={!!amountError}>
              <FieldLabel htmlFor="actual-payment">Amount received ($)</FieldLabel>
              <Input
                id="actual-payment"
                inputMode="decimal"
                placeholder="0.00"
                aria-invalid={!!amountError}
                value={amount}
                disabled={pending}
                onChange={(e) => {
                  setAmount(e.target.value)
                  setError('')
                }}
              />
              {amountError && <FieldError>{amountError}</FieldError>}
            </Field>
          )}
          <Field className="gap-2">
            <FieldLabel className="text-base font-semibold" htmlFor="payment-reason">
              Reason for correction
            </FieldLabel>
            <Textarea
              id="payment-reason"
              rows={2}
              maxLength={240}
              aria-required="true"
              placeholder="What happened?"
              disabled={pending}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {ready && <CorrectionPreview payment={payment} value={value} />}
          <div className="text-muted-foreground flex items-start gap-2 text-sm">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            No refund or receipt will be sent.
          </div>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex gap-2">
            <Button type="button" className="h-11 flex-1 px-2" disabled={pending} variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              type="button"
              className="h-11 flex-[1.4] px-2 font-semibold"
              variant={choice === 'Nothing' ? 'destructive' : 'default'}
              disabled={!valid || pending}
              onClick={() => save(payment)}
            >
              {pending ? (
                'Saving…'
              ) : choice === 'Nothing' ? (
                'Void payment'
              ) : (
                <>
                  <FileCheck2 aria-hidden />
                  Save correction
                </>
              )}
            </Button>
          </div>
        </section>
      )}
    </ShadcnWrapper>
  )
}
