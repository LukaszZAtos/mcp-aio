/**
 * R138: optional signed server manifest.
 *
 * Discovery documents may carry one Ed25519 signature over a small canonical
 * JSON payload: the manifest format version, the canonical server name, the
 * product version and the existing `toolsDigest` (unchanged hash). The
 * snapshot/audit signing key signs it; only the public half is published.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto'

import { canonicalJson } from '../../agent-env-mcp-server/src/lib/canonical.js'
import { SERVER_CARD_NAME } from '../../agent-env-mcp-server/src/lib/server-identity.js'
import type { SurfaceDigestEntry } from '../../agent-env-mcp-server/src/lib/surface-manifest.js'

export { compareSurfaceDigests, surfaceDigestEntry } from '../../agent-env-mcp-server/src/lib/surface-manifest.js'
export type { SurfaceDigestEntry, SurfaceDigestWarning } from '../../agent-env-mcp-server/src/lib/surface-manifest.js'

export const SERVER_MANIFEST_FORMAT = 'mcp-aio.server-manifest.v1'

export interface ServerManifestSignatureFields {
  manifestFormat: typeof SERVER_MANIFEST_FORMAT
  toolsDigest: string
  /** R228/T14: optional surface digests from the R219 surface pin. */
  surface?: SurfaceDigestEntry
  signature: string
  keyId: string
  algorithm: 'Ed25519'
  publicKeyPem: string
  publicKeyFingerprint: string
}

export interface ServerManifestStamp {
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
}

/** Exact bytes signed by Ed25519; keys are sorted by canonicalJson. */
export function manifestSigningPayload(input: {
  serverName?: string
  serverVersion: string
  toolsDigest: string
  surface?: SurfaceDigestEntry
}): string {
  return canonicalJson({
    format: SERVER_MANIFEST_FORMAT,
    serverName: input.serverName ?? SERVER_CARD_NAME,
    serverVersion: input.serverVersion,
    toolsDigest: input.toolsDigest,
    ...(input.surface ? { surface: input.surface } : {}),
  })
}

export function buildServerManifestSignatureFields(args: {
  toolsDigest: string
  stamp: ServerManifestStamp
  surface?: SurfaceDigestEntry
}): ServerManifestSignatureFields {
  return {
    manifestFormat: SERVER_MANIFEST_FORMAT,
    toolsDigest: args.toolsDigest,
    ...(args.surface ? { surface: args.surface } : {}),
    signature: args.stamp.signature,
    keyId: args.stamp.keyId,
    algorithm: 'Ed25519',
    publicKeyPem: args.stamp.publicKeyPem,
    publicKeyFingerprint: args.stamp.publicKeyFingerprint,
  }
}

function manifestSurfaceFromDocument(value: unknown): SurfaceDigestEntry | undefined | null {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const tools = record.toolDescriptionsDigest
  const skills = record.skillsDigest
  if (typeof tools !== 'string' || !/^[a-f0-9]{64}$/.test(tools)) return null
  if (typeof skills !== 'string' || !/^[a-f0-9]{64}$/.test(skills)) return null
  const surface: SurfaceDigestEntry = { toolDescriptionsDigest: tools, skillsDigest: skills }
  if (typeof record.toolCount === 'number' && Number.isInteger(record.toolCount)) surface.toolCount = record.toolCount
  if (typeof record.skillCount === 'number' && Number.isInteger(record.skillCount)) surface.skillCount = record.skillCount
  if (typeof record.bridgeDescriptionsDigest === 'string' && /^[a-f0-9]{64}$/.test(record.bridgeDescriptionsDigest)) {
    surface.bridgeDescriptionsDigest = record.bridgeDescriptionsDigest
  }
  return surface
}

/**
 * Verify a signed discovery document (Server Card or well-known manifest).
 * Accepts an optional out-of-band public key for a strict client.
 */
export function verifyServerManifestSignature(
  document: Record<string, unknown>,
  trustedPublicKeyPem?: string,
): boolean {
  const version = document.version
  const toolsDigest = document.toolsDigest
  const signature = document.signature
  const publicKeyPem = trustedPublicKeyPem ?? document.publicKeyPem
  if (
    document.manifestFormat !== SERVER_MANIFEST_FORMAT ||
    document.algorithm !== 'Ed25519' ||
    typeof version !== 'string' ||
    typeof toolsDigest !== 'string' ||
    typeof signature !== 'string' ||
    !/^[a-f0-9]{64}$/.test(toolsDigest) ||
    typeof publicKeyPem !== 'string' ||
    !publicKeyPem.trim()
  ) {
    return false
  }
  try {
    const surface = manifestSurfaceFromDocument(document.surface)
    if (surface === null) return false
    const payload = manifestSigningPayload({
      serverVersion: version,
      toolsDigest,
      ...(surface ? { surface } : {}),
    })
    return cryptoVerify(
      null,
      Buffer.from(payload, 'utf8'),
      createPublicKey(publicKeyPem),
      Buffer.from(signature, 'base64url'),
    )
  } catch {
    return false
  }
}
