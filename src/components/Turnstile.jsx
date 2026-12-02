import { useEffect, useImperativeHandle, useRef } from 'react'
import { TURNSTILE_SITE_KEY, loadTurnstile } from '../lib/turnstile'

// Cloudflare Turnstile captcha widget. Renders nothing if VITE_TURNSTILE_SITE_KEY isn't set.
/**
 * @param {{ onToken: (token: string) => void, ref?: React.Ref<{ reset: () => void }> }} props
 * Calls onToken with a token when solved and with '' when it expires or errors.
 * Call ref.current.reset() after each submit: tokens are single-use.
 */
export default function Turnstile({ onToken, ref }) {
  const containerRef = useRef(null)
  const widgetIdRef = useRef(null)
  const onTokenRef = useRef(onToken)

  useEffect(() => {
    onTokenRef.current = onToken
  }, [onToken])

  useImperativeHandle(ref, () => ({
    reset() {
      onTokenRef.current('')
      if (widgetIdRef.current !== null) window.turnstile?.reset(widgetIdRef.current)
    },
  }), [])

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return undefined
    let cancelled = false

    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !containerRef.current) return
        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(''),
          'error-callback': () => onTokenRef.current(''),
        })
      })
      .catch((err) => console.error(err))

    return () => {
      cancelled = true
      if (widgetIdRef.current !== null) {
        window.turnstile?.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    }
  }, [])

  if (!TURNSTILE_SITE_KEY) return null
  return <div ref={containerRef} className="turnstile-widget" style={{ minHeight: 65, margin: '10px 0' }} />
}
