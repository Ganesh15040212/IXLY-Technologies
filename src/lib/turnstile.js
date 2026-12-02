// Cloudflare Turnstile captcha: site key and script loader.
// If VITE_TURNSTILE_SITE_KEY isn't set (local dev) no captcha is shown, and the
// server skips the check outside production.
export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || ''

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let scriptPromise = null

export function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = SCRIPT_SRC
      script.async = true
      script.onload = () => resolve(window.turnstile)
      script.onerror = () => {
        scriptPromise = null
        script.remove()
        reject(new Error('Failed to load the captcha script'))
      }
      document.head.appendChild(script)
    })
  }
  return scriptPromise
}
