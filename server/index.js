import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'
import { sendContactEmails } from './mailer.js'

// Load server/.env regardless of the working directory the host starts us in
// (Webuzo's app manager doesn't guarantee cwd is this folder).
dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) })

// CORS_ORIGIN may list several origins, e.g. "https://example.com,https://www.example.com".
// Only needed when the frontend calls the API cross-origin (VITE_API_BASE_URL set).
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

const app = express()
// Number of reverse proxies in front of the app (Webuzo's web server = 1; add 1
// for Cloudflare). Using `true` would let clients spoof X-Forwarded-For and
// dodge the per-IP rate limit below.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1))
app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '20kb' }))

function validate({ name, email, phone, message }) {
  const errors = []
  if (!name || !name.trim()) errors.push('Name is required.')
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Valid email is required.')
  if (!phone || !/^[0-9]{10,15}$/.test(phone)) errors.push('Valid phone number is required.')
  if (!message || !message.trim()) errors.push('Message is required.')
  return errors
}

function envInt(name, fallback) {
  const value = Number.parseInt(process.env[name], 10)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

// Each submission sends a confirmation email to an address the visitor types in,
// so without limits the form could be used to spam arbitrary inboxes from our mailbox.
const contactPerIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: envInt('CONTACT_LIMIT_PER_IP', 5),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { errors: ['Too many submissions. Please try again in a few minutes.'] },
})

// Global cap across all IPs, to bound distributed abuse (many IPs, few requests each).
const contactGlobalLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: envInt('CONTACT_LIMIT_PER_HOUR', 50),
  keyGenerator: () => 'global',
  // Only count requests that actually sent mail, so junk/invalid posts can't use up the budget.
  skipFailedRequests: true,
  standardHeaders: false,
  legacyHeaders: false,
  message: { errors: ['We are receiving a high volume of messages. Please try again later or email us directly.'] },
  handler: (req, res, next, options) => {
    console.warn('Contact form global rate limit reached')
    res.status(options.statusCode).json(options.message)
  },
})

const api = express.Router()

api.get('/health', (req, res) => {
  res.json({ ok: true })
})

api.post('/contact', contactPerIpLimiter, contactGlobalLimiter, async (req, res) => {
  const { name = '', email = '', phone = '', company = '', message = '' } = req.body || {}
  const errors = validate({ name, email, phone, message })
  if (errors.length) {
    return res.status(400).json({ errors })
  }

  try {
    await sendContactEmails({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      company: company.trim(),
      message: message.trim(),
    })
    res.json({ success: true })
  } catch (err) {
    console.error('Failed to send contact email:', err)
    res.status(500).json({ errors: ['Failed to send email. Please try again later.'] })
  }
})

// Mounted twice so it works whether the reverse proxy forwards "/api/contact"
// as-is or strips the "/api" base path and forwards "/contact".
app.use('/api', api)
app.use('/', api)

const port = process.env.PORT || 4000
app.listen(port, () => console.log(`Contact API listening on port ${port}`))
