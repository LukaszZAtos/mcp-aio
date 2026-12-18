/**
 * R194: owner check shared by TraceStore, RunStore and the REST routes.
 *
 * An operator/admin sees every record, including legacy records without an
 * owner. A token sees only records written for its own tokenId; legacy records
 * (missing tokenId or tokenId === null) stay operator-only.
 */
export interface OwnerAccess {
  ownerId?: string | null
  operator?: boolean
}

export function canAccessOwner(ownerTokenId: string | null | undefined, access?: OwnerAccess): boolean {
  if (!access || access.operator) return true
  const owner = access.ownerId ?? null
  if (!owner) return false
  return typeof ownerTokenId === 'string' && ownerTokenId === owner
}
