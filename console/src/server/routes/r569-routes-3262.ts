/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  AI_CATALOG_MEDIA_TYPE: any
  AI_CATALOG_PATH: any
  MCP_SETUP_MEDIA_TYPE: any
  MCP_SETUP_PATH: any
  SERVER_CARD_MEDIA_TYPE: any
  SERVER_CARD_PATH: any
  buildAiCatalog: any
  buildMcpSetup: any
  buildServerCard: any
  describeError: any
  firstHeaderValue: any
  getOAuthService: any
  manifestSigningEnabled: any
  oauthClientKey: any
  oauthFormBody: any
  oauthSessionFromCookie: any
  requestBaseUrl: any
  sendDiscoveryDocument: any
  sendManifestSigningError: any
  sendOAuthResult: any
  sendWellKnown: any
  signedManifest: any
  wellKnownVersion: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    AI_CATALOG_MEDIA_TYPE,
    AI_CATALOG_PATH,
    MCP_SETUP_MEDIA_TYPE,
    MCP_SETUP_PATH,
    SERVER_CARD_MEDIA_TYPE,
    SERVER_CARD_PATH,
    buildAiCatalog,
    buildMcpSetup,
    buildServerCard,
    describeError,
    firstHeaderValue,
    getOAuthService,
    manifestSigningEnabled,
    oauthClientKey,
    oauthFormBody,
    oauthSessionFromCookie,
    requestBaseUrl,
    sendDiscoveryDocument,
    sendManifestSigningError,
    sendOAuthResult,
    sendWellKnown,
    signedManifest,
    wellKnownVersion,
  } = deps

  app.get('/.well-known/oauth-protected-resource', async (req, res) =>
    sendWellKnown(res, 200, (await getOAuthService()).protectedResourceMetadata(requestBaseUrl(req))),
  )
  app.get('/.well-known/oauth-authorization-server', async (req, res) =>
    sendWellKnown(res, 200, (await getOAuthService()).authorizationServerMetadata(requestBaseUrl(req))),
  )
  app.post('/oauth/register', async (req, res) => {
    try {
      sendOAuthResult(res, await (await getOAuthService()).registerClient(req.body, oauthClientKey(req)))
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.get('/authorize', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await (await getOAuthService()).beginAuthorization({
          query: req.query as Record<string, unknown>,
          baseUrl: requestBaseUrl(req),
          clientKey: oauthClientKey(req),
          session,
        }),
      )
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/login', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await (await getOAuthService()).login({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
        }),
      )
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.get('/oauth/consent', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await (await getOAuthService()).consentPage({
          requestId: typeof req.query.id === 'string' ? req.query.id : '',
          session,
          clientKey: oauthClientKey(req),
        }),
      )
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/consent', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await (await getOAuthService()).decideConsent({
          body: oauthFormBody(req),
          session,
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
        }),
      )
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/token', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await (await getOAuthService()).exchangeToken({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
          dpopHeader: firstHeaderValue(req.headers.dpop),
          authorizationHeader: firstHeaderValue(req.headers.authorization),
        }),
      )
    } catch (error: any) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/revoke', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await (await getOAuthService()).revokeTokenRequest({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
          authorizationHeader: firstHeaderValue(req.headers.authorization),
        }),
      )
    } catch {
      sendOAuthResult(res, {
        status: 500,
        json: { error: 'server_error', error_description: 'The revocation request could not be processed.' },
      })
    }
  })
  app.get(SERVER_CARD_PATH, async (req, res) => {
    try {
      const manifestSignature = manifestSigningEnabled ? await signedManifest(wellKnownVersion) : undefined
      sendDiscoveryDocument(req, res, {
        mediaType: SERVER_CARD_MEDIA_TYPE,
        body: buildServerCard({ baseUrl: requestBaseUrl(req), version: wellKnownVersion, manifestSignature }),
        acceptHint: `Send Accept: ${SERVER_CARD_MEDIA_TYPE} to get the Server Card.`,
      })
    } catch {
      sendManifestSigningError(res)
    }
  })
  app.get(AI_CATALOG_PATH, async (req, res) => {
    try {
      const manifestSignature = manifestSigningEnabled ? await signedManifest(wellKnownVersion) : undefined
      sendDiscoveryDocument(req, res, {
        mediaType: AI_CATALOG_MEDIA_TYPE,
        body: buildAiCatalog({ baseUrl: requestBaseUrl(req), version: wellKnownVersion, manifestSignature }),
        acceptHint: `Send Accept: ${AI_CATALOG_MEDIA_TYPE} to get the AI Catalog.`,
      })
    } catch {
      sendManifestSigningError(res)
    }
  })
  // R144: public machine-readable connection recipe referenced by the 401
  // authorizationDenial remediation.url and the Server Card _meta pointer.
  app.get(MCP_SETUP_PATH, (req, res) =>
    sendDiscoveryDocument(req, res, {
      mediaType: MCP_SETUP_MEDIA_TYPE,
      body: buildMcpSetup({ baseUrl: requestBaseUrl(req), version: wellKnownVersion }),
      acceptHint: `Send Accept: ${MCP_SETUP_MEDIA_TYPE} to get the MCP setup recipe.`,
    }),
  )
}
