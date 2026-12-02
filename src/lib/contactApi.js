/**
 * Posts a contact/enquiry form to the API.
 * Resolves to { ok: true } or { ok: false, errors: string[] }; never throws.
 *
 * Only a failed fetch() is reported as a network problem. A non-JSON reply
 * (e.g. an HTML error page from a misconfigured host) is reported as a server
 * error with its status code, so it isn't mistaken for the visitor's connection.
 */
export async function submitContactForm(payload) {
  const apiBase = import.meta.env.VITE_API_BASE_URL || ''

  let response
  try {
    response = await fetch(`${apiBase}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch {
    return { ok: false, errors: ['Could not reach the server. Please check your internet connection and try again.'] }
  }

  let data = null
  try {
    data = await response.json()
  } catch {
    // Not JSON: fall through to the generic server error below.
  }

  if (response.ok && data?.success) return { ok: true }

  if (Array.isArray(data?.errors) && data.errors.length) {
    return { ok: false, errors: data.errors }
  }
  const detail = response.ok ? 'unexpected response' : `error ${response.status}`
  return {
    ok: false,
    errors: [`Something went wrong on our side (${detail}). Please try again later or email us at cst@ixly.in.`],
  }
}
