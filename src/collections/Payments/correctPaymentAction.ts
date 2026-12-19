'use server'

import config from '@payload-config'
import { getPayload } from 'payload'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import type { Correction } from './correction'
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
