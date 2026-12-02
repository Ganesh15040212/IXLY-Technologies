// Framework-agnostic contact-form handler, shared by the Express server
// (server/index.js, used on Webuzo) and the Vercel function (api/contact.js).
import { verifyCaptcha } from './captcha.js'
import { sendContactEmails } from './mailer.js'

const MAX_LENGTH = { name: 100, email: 254, phone: 15, company: 200, message: 5000 }

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function validate({ name, email, phone, company, message }) {
  const errors = []
  if (!name) errors.push('Name is required.')
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Valid email is required.')
  if (!phone || !/^[0-9]{10,15}$/.test(phone)) errors.push('Valid phone number is required.')
  if (!message) errors.push('Message is required.')

  const fields = { name, email, phone, company, message }
  for (const [field, max] of Object.entries(MAX_LENGTH)) {
    if (fields[field].length > max) errors.push(`${field[0].toUpperCase()}${field.slice(1)} is too long (max ${max} characters).`)
  }
  return errors
}

/**
 * Validates a submission, checks the captcha, and sends the emails.
 * Returns { status, body } for the caller to send as JSON.
 */
export async function handleContactSubmission(body, { ip } = {}) {
  const input = body && typeof body === 'object' ? body : {}
  const fields = {
    name: text(input.name),
    email: text(input.email),
    phone: text(input.phone),
    company: text(input.company),
    message: text(input.message),
  }

  // Validate before the captcha so a typo doesn't burn the visitor's single-use token.
  const errors = validate(fields)
  if (errors.length) return { status: 400, body: { errors } }

  const captcha = await verifyCaptcha(input.captchaToken, ip)
  if (!captcha.ok) return { status: captcha.status, body: { errors: [captcha.message] } }

  try {
    await sendContactEmails(fields)
    return { status: 200, body: { success: true } }
  } catch (err) {
    console.error('Failed to send contact email:', err)
    return { status: 500, body: { errors: ['Failed to send email. Please try again later.'] } }
  }
}
