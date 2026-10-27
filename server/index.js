import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'
import cors from 'cors'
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
app.set('trust proxy', true)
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

const api = express.Router()

api.get('/health', (req, res) => {
  res.json({ ok: true })
})

api.post('/contact', async (req, res) => {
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
