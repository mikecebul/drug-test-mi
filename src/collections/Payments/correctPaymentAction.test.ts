import { expect, test, vi } from 'vitest'
import { correctPaymentAction, findCorrections } from './correctPaymentAction'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findByID: vi.fn(), find: vi.fn(), transaction: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => mocks }))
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

const target = { collection: 'drug-tests', id: 'a'.repeat(24), clientId: 'b'.repeat(24) } as const
const operator = { collection: 'admins', role: 'superAdmin' }
test('only a super admin can look up payment choices', async () => {
  mocks.auth.mockResolvedValueOnce({ user: { collection: 'admins', role: 'admin' } })
  await expect(findCorrections(target)).rejects.toThrow(/super admin/i)
})

test('rejects a history row that no longer belongs to the client', async () => {
  mocks.auth.mockResolvedValueOnce({ user: operator })
  mocks.findByID.mockResolvedValueOnce({ relatedClient: 'another-client' })
  const before = mocks.find.mock.calls.length
  expect(await findCorrections(target)).toEqual([])
  expect(mocks.find).toHaveBeenCalledTimes(before)
})

test('scopes direct, allocated and reserved payments to the saved client and excludes processor records', async () => {
  mocks.auth.mockResolvedValueOnce({ user: operator })
  mocks.findByID.mockResolvedValueOnce({ relatedClient: target.clientId, sourceBooking: 'booking' })
  const payment = {
    id: 'one',
    relatedClient: target.clientId,
    method: 'cash',
    status: 'posted',
    source: 'guided-workflow',
    receiptEmail: 'hidden@example.com',
    allocations: [{ amount: 20 }, { amount: 10 }],
  }
  mocks.find.mockResolvedValueOnce({
    docs: [
      payment,
      { ...payment, id: 'two', method: 'check' },
      { ...payment, id: 'three', stripePaymentIntentId: 'external' },
    ],
  })
  const choices = await findCorrections(target)
  expect(choices.map((p) => p.id)).toEqual(['one', 'two'])
  expect(choices[0].shared).toBe(true)
  expect(choices[0]).not.toHaveProperty('receiptEmail')
  expect(mocks.find).toHaveBeenLastCalledWith(
    expect.objectContaining({
      overrideAccess: false,
      user: operator,
      where: {
        and: [
          {
            and: [
              { relatedClient: { equals: target.clientId } },
              {
                or: [
                  { relatedDrugTest: { equals: target.id } },
                  { 'allocations.drugTest': { equals: target.id } },
                  {
                    and: [{ relatedBooking: { equals: 'booking' } }, { reservedForBookingAmount: { greater_than: 0 } }],
                  },
                ],
              },
            ],
          },
          { status: { equals: 'posted' } },
          { method: { in: ['cash', 'check'] } },
        ],
      },
    }),
  )
})
