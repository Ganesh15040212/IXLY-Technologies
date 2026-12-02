const TOKEN_CACHE = new Map()

// Upper bound for each call to Microsoft, so a slow/unreachable endpoint can't
// hold the visitor's request (and a server connection) open indefinitely.
const REQUEST_TIMEOUT_MS = 10_000

async function fetchWithTimeout(url, options, label) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw new Error(`${label} timed out after ${REQUEST_TIMEOUT_MS / 1000}s`)
    }
    throw err
  }
}

/**
 * Extracts a bare email address from either "Name <email@domain>" or "email@domain".
 */
export function extractEmailAddress(value) {
  const match = /<([^>]+)>/.exec(value || '')
  return (match ? match[1] : (value || '')).trim()
}

/**
 * Fetches and caches an app-only OAuth 2.0 access token for Microsoft Graph
 * using the client credentials grant flow.
 */
async function getAccessToken({ tenantId, clientId, clientSecret }) {
  const cacheKey = `${tenantId}:${clientId}`
  const cached = TOKEN_CACHE.get(cacheKey)
  if (cached && Date.now() < cached.expiresAt) {
    return cached.accessToken
  }

  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  })

  const response = await fetchWithTimeout(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  }, 'Microsoft OAuth token request')

  const payload = await response.json().catch(() => ({}))
  if (!response.ok || !payload.access_token) {
    const detail = payload.error_description || payload.error || response.statusText
    throw new Error(`Microsoft OAuth token request failed (${response.status}): ${detail}`)
  }

  const expiresInSec = Number(payload.expires_in) || 3600
  // Refresh 60 seconds early to avoid using a token right at expiration.
  TOKEN_CACHE.set(cacheKey, {
    accessToken: payload.access_token,
    expiresAt: Date.now() + Math.max(expiresInSec - 60, 30) * 1000,
  })

  return payload.access_token
}

/**
 * Sends an HTML email via Microsoft Graph API (/users/{senderUser}/sendMail).
 */
export async function sendGraphMail({
  tenantId,
  clientId,
  clientSecret,
  senderUser,
  to,
  subject,
  html,
  replyTo,
}) {
  if (!tenantId || !clientId || !clientSecret) {
    throw new Error(
      'Microsoft Graph OAuth 2.0 is not configured. Set MS_TENANT_ID, MS_CLIENT_ID, and MS_CLIENT_SECRET in the .env file.'
    )
  }

  const mailbox = extractEmailAddress(senderUser)
  const toAddress = extractEmailAddress(to)
  const replyToAddress = replyTo ? extractEmailAddress(replyTo) : ''

  if (!mailbox) {
    throw new Error('Missing sender mailbox. Set MS_SENDER_EMAIL or MAIL_FROM in the .env file.')
  }

  const accessToken = await getAccessToken({ tenantId, clientId, clientSecret })
  const sendUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/sendMail`

  const message = {
    subject,
    body: {
      contentType: 'HTML',
      content: html,
    },
    toRecipients: [{ emailAddress: { address: toAddress } }],
  }

  if (replyToAddress) {
    message.replyTo = [{ emailAddress: { address: replyToAddress } }]
  }

  const response = await fetchWithTimeout(sendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message,
      saveToSentItems: true,
    }),
  }, 'Microsoft Graph sendMail')

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      // Permissions are baked into the token when it's issued. Drop the cached
      // one so a fix in Entra (admin consent, new secret) applies on the next
      // request instead of after the token expires (~1 hour).
      TOKEN_CACHE.delete(`${tenantId}:${clientId}`)
    }
    const errText = await response.text().catch(() => response.statusText)
    throw new Error(`Microsoft Graph sendMail failed (${response.status}): ${errText}`)
  }
}
