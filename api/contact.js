// Vercel serverless function serving POST /api/contact.
// Same logic as the Express server in server/ (used on Webuzo); configure the
// mail + captcha env vars in Vercel → Project → Settings → Environment Variables.
import { handleContactSubmission } from '../server/contactHandler.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ errors: ['Method not allowed.'] })
  }

  let body
  try {
    body = req.body // parsed lazily by Vercel; throws on malformed JSON
  } catch {
    return res.status(400).json({ errors: ['Invalid request body.'] })
  }

  // Set by Vercel's edge to the real client IP; only used as a hint for the captcha check.
  const ip = req.headers['x-real-ip'] || undefined
  const { status, body: result } = await handleContactSubmission(body, { ip })
  return res.status(status).json(result)
}
