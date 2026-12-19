'use client'

import { useAuth, useDocumentInfo, useFormModified } from '@payloadcms/ui'
import { ReceiptText } from 'lucide-react'
import type { DefaultCellComponentProps } from 'payload'
import { useState, useTransition } from 'react'
import type { Admin } from '@/payload-types'
import { ShadcnWrapper } from '@/components/ShadcnWrapper'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { APP_TIMEZONE } from '@/lib/date-utils'
import { CorrectionForm } from './CorrectPayment.client'
import { findCorrections } from './correctPaymentAction'
import type { PaymentSummary, PaymentTarget } from './correction'

export function TestCorrection() {
  const { id } = useDocumentInfo()
  return id ? <RecordCorrection collection="drug-tests" id={String(id)} /> : null
}

export function TestCorrectionCell({ rowData }: DefaultCellComponentProps) {
  return <RecordCorrection collection="drug-tests" id={String(rowData.id)} />
}

export function PaymentCorrectionCell({ rowData }: DefaultCellComponentProps) {
  if (rowData.status !== 'posted' || !['cash', 'check'].includes(rowData.method)) return null
  return <RecordCorrection collection="payments" id={String(rowData.id)} />
}

function RecordCorrection({ collection, id }: PaymentTarget) {
  const { user } = useAuth<Admin>()
  const { collectionSlug, id: parentId } = useDocumentInfo()
  const modified = useFormModified()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [payments, setPayments] = useState<PaymentSummary[]>([])
  const [selected, setSelected] = useState<PaymentSummary>()
  const [error, setError] = useState('')
  if (user?.role !== 'superAdmin' || !parentId || (collectionSlug !== 'clients' && collectionSlug !== 'drug-tests'))
    return null
  const clientId = collectionSlug === 'clients' ? String(parentId) : undefined
  function show() {
    setSelected(undefined)
    setError('')
    setPayments([])
    setOpen(true)
    if (modified) {
      setError('Save or discard your unsaved record changes before correcting a payment.')
      return
    }
    start(async () => {
      try {
        const entries = await findCorrections({ collection, id, clientId })
        setPayments(entries)
        if (entries.length === 1) setSelected(entries[0])
        if (!entries.length) setError('No posted cash or check payment is available to correct for this record.')
      } catch {
        setError('Could not load payments. Close and try again.')
      }
    })
  }
  return (
    <ShadcnWrapper>
      <Button
        type="button"
        size={clientId ? 'clear' : 'sm'}
        variant={clientId ? 'ghost' : 'outline'}
        className={clientId ? 'size-8' : undefined}
        aria-label="Correct payment"
        title={clientId ? 'Correct payment' : undefined}
        disabled={pending}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          show()
        }}
      >
        {clientId ? <ReceiptText className="size-4" strokeWidth={1.5} aria-hidden /> : 'Correct payment'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-0" showCloseButton={!selected}>
          <DialogTitle className={selected ? 'sr-only' : 'px-5 pt-5'}>
            {payments.length > 1 ? 'Choose a payment' : 'Correct payment'}
          </DialogTitle>
          {selected ? (
            <CorrectionForm payment={selected} onClose={() => setOpen(false)} />
          ) : (
            <div className="grid gap-2 px-5 pb-5 text-sm">
              {pending ? 'Loading payments…' : error}
              {payments.map((payment) => (
                <Button
                  type="button"
                  key={payment.id}
                  variant="outline"
                  className="h-auto flex-wrap justify-between"
                  onClick={() => setSelected(payment)}
                >
                  <span>
                    {new Date(payment.collectedAt ?? payment.createdAt).toLocaleString('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: APP_TIMEZONE,
                    })}
                  </span>
                  <span className="capitalize">
                    {payment.method} · ${payment.amount.toFixed(2)}
                  </span>
                </Button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </ShadcnWrapper>
  )
}
