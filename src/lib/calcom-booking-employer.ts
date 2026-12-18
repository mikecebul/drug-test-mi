import type { Payload } from 'payload'
import type { Booking } from '@/payload-types'
import { isLCEMSEmployerReferral, LCEMS_DRUG_TEST_CAL_LINK } from '@/utilities/calcom-config'

const lcemsSlug = LCEMS_DRUG_TEST_CAL_LINK.split('/').pop()

export function isLCEMSBooking(booking: Pick<Booking, 'eventTypeId' | 'type'>) {
  return booking.eventTypeId === 3714010 || booking.type?.trim().toLowerCase() === lcemsSlug
}

export async function findLCEMSEmployer(payload: Payload) {
  const { docs } = await payload.find({
    collection: 'employers',
    where: {
      and: [
        { isActive: { equals: true } },
        { or: [{ name: { like: 'LCEMS' } }, { name: { like: 'Lake Charlevoix EMS' } }] },
      ],
    },
    depth: 0,
    pagination: false,
  })

  // Never guess between recipients when multiple profiles match.
  const matches = docs.filter((employer) => isLCEMSEmployerReferral(employer.name))
  return matches.length === 1 ? matches[0] : null
}
