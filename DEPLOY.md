# Deploying on Webuzo

The site has two parts:

| Part | What it is | Where it goes on Webuzo |
|---|---|---|
| Frontend | Static React build (`dist/`) | The domain's document root (e.g. `public_html/`) |
| Contact API | Node/Express app (`server/`) that sends contact-form email | A Node.js app in Webuzo's **Application Manager**, served at `/api` |

## 1. Build the frontend (on your machine)

Vite 8 needs Node 20.19+, so build locally rather than on the server.

```bash
npm install
npm run build
```

`VITE_*` values in `.env` are baked into the build, so set them **before** building:

- `VITE_API_BASE_URL` — leave **empty** if the API is served at `/api` on the same domain (recommended). Only set it (e.g. `https://api.yourdomain.com`) if you host the API on a separate subdomain.
- `VITE_CLOUDINARY_CLOUD_NAME` — set it so testimonial videos stream from Cloudinary instead of the server.

## 2. Upload the frontend

Upload the **contents** of `dist/` (not the folder itself) into the domain's document root, including the hidden `.htaccess` file. It makes page refreshes on routes like `/about-us` work, and sets caching and compression.

`.htaccess` needs Webuzo's web server to be **Apache or OpenLiteSpeed**. If the domain uses Nginx, add an equivalent `try_files $uri /index.html;` rule instead.

## 3. Deploy the contact API

### Email: Microsoft 365 OAuth 2.0 (one-time setup)

Contact-form email is sent through the Microsoft Graph API using OAuth 2.0 client credentials (`MAIL_PROVIDER=graph`), not SMTP passwords.

1. **Entra ID → App registrations → New registration.** Copy the **Directory (tenant) ID** into `MS_TENANT_ID` and the **Application (client) ID** into `MS_CLIENT_ID`.
2. **API permissions → Add → Microsoft Graph → Application permissions → `Mail.Send`**, then **Grant admin consent**.
3. **Certificates & secrets → New client secret.** Put its **Value** (not the Secret ID) into `MS_CLIENT_SECRET`. Use a separate secret for production rather than the one on your dev machine.
4. **Restrict the app to the one mailbox.** On its own, `Mail.Send` lets the app send as *any* mailbox in the tenant. In Exchange Online PowerShell (`Connect-ExchangeOnline`):

   ```powershell
   New-ApplicationAccessPolicy -AppId <MS_CLIENT_ID> -PolicyScopeGroupId cst@ixly.in -AccessRight RestrictAccess -Description "Website contact form"
   Test-ApplicationAccessPolicy -AppId <MS_CLIENT_ID> -Identity cst@ixly.in       # AccessCheckResult: Granted
   Test-ApplicationAccessPolicy -AppId <MS_CLIENT_ID> -Identity someone@ixly.in   # AccessCheckResult: Denied
   ```

   The policy can take up to an hour to take effect.
5. **Note the secret's expiry date and set a reminder.** When the secret expires, the form stops sending mail and visitors only see a generic error. Before it expires, create a new secret, update `MS_CLIENT_SECRET` in the server's `.env`, restart the app, then delete the old secret.

Mail is sent from `MS_SENDER_EMAIL`, which must be a licensed or shared mailbox. Recipients see that mailbox's own display name, so `MAIL_FROM` has no effect in Graph mode.

### Abuse protection

Every submission also emails the address the visitor typed in, so `/api/contact` is rate limited:

- `CONTACT_LIMIT_PER_IP` (default 5) submissions per visitor IP per 15 minutes.
- `CONTACT_LIMIT_PER_HOUR` (default 50) successful submissions per hour across all visitors. A `Contact form global rate limit reached` line in the app log means this cap was hit.
- `TRUST_PROXY_HOPS` (default 1) is how many proxies sit in front of the app. Set it to **2** if the domain is behind Cloudflare. Otherwise every visitor shares one IP and they hit the per-IP limit together.

Limits are kept in memory, so they reset when the app restarts.

### Deploy steps

The API needs **Node 18+** on the server (it uses Node's built-in `fetch`).

1. Upload the `server/` folder (without `node_modules/` and without your local `.env`) to a folder outside the document root, e.g. `/home/<user>/ixly-server`.
2. Upload `server/.env.production` into that folder **renamed to `.env`**. `index.js` only reads `.env`. Then lock it down over SSH: `chmod 600 .env`. It holds the Microsoft 365 OAuth secret, so never commit it; it is gitignored. If you don't have `.env.production`, create `.env` from `server/.env.example` instead.
3. In Webuzo: **Application Manager → Add Application**
   - Type: **Node.js**
   - Domain: your domain
   - Application URL / base path: `/api`
   - Application path: the folder from step 1
   - Startup file: `index.js` (start command `npm start` if asked)
   - Port: any free port, and set the same value as `PORT` in `server/.env`
4. Install dependencies (from Webuzo's install-dependencies button, or over SSH in that folder): `npm install --omit=dev`
5. Start the app.

The API answers on both `/api/contact` and `/contact`, so it works whether or not Webuzo strips the `/api` base path when proxying.

## 4. Check it works

- `https://yourdomain.com/api/health` should return `{"ok":true}`
- Refresh a deep page like `https://yourdomain.com/contact-us`; it should load, not 404
- Submit the contact form; you should get the admin email and the confirmation email
- If no email arrives, check the app log in Application Manager:
  - `Microsoft OAuth token request failed`: the tenant ID, client ID or secret is wrong, or the secret has expired.
  - `sendMail failed (403)`: admin consent is missing, or the access policy doesn't include `MS_SENDER_EMAIL`.
  - `sendMail failed (404)`: `MS_SENDER_EMAIL` isn't a mailbox in the tenant.
  - `timed out after 10s`: the server can't reach `login.microsoftonline.com` or `graph.microsoft.com`; check its outbound firewall.

## Updating later

- Frontend change: `npm run build`, then re-upload `dist/` contents.
- API change: upload the changed `server/` files and restart the app in Application Manager.
