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

export const SERVER_MANIFEST_FORMAT = 'mcp-aio.server-manifest.v1'

export interface ServerManifestSignatureFields {
  manifestFormat: typeof SERVER_MANIFEST_FORMAT
  toolsDigest: string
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
}): string {
  return canonicalJson({
    format: SERVER_MANIFEST_FORMAT,
    serverName: input.serverName ?? SERVER_CARD_NAME,
    serverVersion: input.serverVersion,
    toolsDigest: input.toolsDigest,
  })
}

export function buildServerManifestSignatureFields(args: {
  toolsDigest: string
  stamp: ServerManifestStamp
}): ServerManifestSignatureFields {
  return {
    manifestFormat: SERVER_MANIFEST_FORMAT,
    toolsDigest: args.toolsDigest,
    signature: args.stamp.signature,
    keyId: args.stamp.keyId,
    algorithm: 'Ed25519',
    publicKeyPem: args.stamp.publicKeyPem,
    publicKeyFingerprint: args.stamp.publicKeyFingerprint,
  }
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
    const payload = manifestSigningPayload({ serverVersion: version, toolsDigest })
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
