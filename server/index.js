import { existsSync } from 'fs'
import { extname } from 'path'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'
import compression from 'compression'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'
import { handleContactSubmission } from './contactHandler.js'

// Env file: server/.env when present (Webuzo, where server/ is deployed on its
// own), otherwise the project's single root .env (local development).
// Paths are resolved from this file, since Webuzo doesn't guarantee the cwd.
const serverEnv = fileURLToPath(new URL('./.env', import.meta.url))
const rootEnv = fileURLToPath(new URL('../.env', import.meta.url))
dotenv.config({ path: existsSync(serverEnv) ? serverEnv : rootEnv })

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
app.use(compression())
app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '20kb' }))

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
  const { status, body } = await handleContactSubmission(req.body, { ip: req.ip })
  res.status(status).json(body)
})

app.use('/api', api)

// Single-app hosting (e.g. Hostinger Node.js apps): when the built website is
// next to the server, serve it too, so pages and /api share one domain.
// On cPanel/Webuzo only server/ is uploaded, so this is skipped there.
const distDir = fileURLToPath(new URL('../dist', import.meta.url))
const servesWebsite = existsSync(`${distDir}/index.html`)

if (servesWebsite) {
  app.use(express.static(distDir, {
    index: false,
    maxAge: '7d',
    setHeaders(res, filePath) {
      // Vite's hashed bundles never change; everything else may, after a redeploy.
      if (/[\\/]assets[\\/][^\\/]+-[\w-]{8}\.(js|css)$/.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      }
    },
  }))
  // Client-side routes (/about-us, /contact-us, ...) get the app shell. A missing
  // file (has an extension) gets a real 404 instead of HTML.
  app.get('*', (req, res, next) => {
    if (extname(req.path)) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(`${distDir}/index.html`)
  })
} else {
  // API-only hosting: also answer without the /api prefix, in case the
  // reverse proxy strips the base path before forwarding.
  app.use('/', api)
}

const port = process.env.PORT || 4000
app.listen(port, () => {
  console.log(`Listening on port ${port}${servesWebsite ? ' (website + /api)' : ' (API only)'}`)
})
