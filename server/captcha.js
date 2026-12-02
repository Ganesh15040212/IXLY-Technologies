// Cloudflare Turnstile server-side verification.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const REQUEST_TIMEOUT_MS = 10_000

const UNAVAILABLE = 'The contact form is temporarily unavailable. Please email us at cst@ixly.in.'

/**
 * Verifies a Turnstile token. Returns { ok: true } or { ok: false, status, message }.
 *
 * Without TURNSTILE_SECRET_KEY the check is skipped in development, but in
 * production (NODE_ENV=production, which Vercel sets) submissions are refused,
 * so a missing key can't silently leave the form unprotected.
 */
export async function verifyCaptcha(token, remoteIp) {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('TURNSTILE_SECRET_KEY is not set; refusing contact form submissions.')
      return { ok: false, status: 503, message: UNAVAILABLE }
    }
    return { ok: true }
  }

  if (typeof token !== 'string' || !token || token.length > 2048) {
    return { ok: false, status: 400, message: 'Please complete the captcha check and try again.' }
  }

  const body = new URLSearchParams({ secret, response: token })
  if (remoteIp) body.set('remoteip', remoteIp)

  let result
  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    result = await response.json()
  } catch (err) {
    console.error('Captcha verification request failed:', err)
    return { ok: false, status: 503, message: 'Could not verify the captcha right now. Please try again in a moment.' }
  }

  if (result?.success) return { ok: true }

  const codes = result?.['error-codes'] || []
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
    console.error('TURNSTILE_SECRET_KEY is invalid:', codes)
    return { ok: false, status: 503, message: UNAVAILABLE }
  }
  console.warn('Captcha rejected:', codes)
  return { ok: false, status: 400, message: 'Captcha check failed or expired. Please try again.' }
}
