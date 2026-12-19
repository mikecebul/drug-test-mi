import { expect, test, vi } from 'vitest'
import { correctPaymentAction } from './correctPaymentAction'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), transaction: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => ({ auth: mocks.auth }) }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./services/withPayloadTransaction', () => ({ withPayloadTransaction: mocks.transaction }))

test.each([null, { collection: 'admins', role: 'admin' }, { collection: 'clients', role: 'superAdmin' }])(
  'rejects unauthorized operator %o before opening a transaction',
  async (user) => {
    mocks.auth.mockResolvedValueOnce({ user })
    const result = await correctPaymentAction({ id: 'p', amount: 0, updatedAt: 'v1', reason: 'Mistake' })
    expect(result.error).toMatch(/super admin/i)
    expect(mocks.transaction).not.toHaveBeenCalled()
  },
)
