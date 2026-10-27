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

1. Upload the `server/` folder (without `node_modules/`) to a folder outside the document root, e.g. `/home/<user>/ixly-server`.
2. Create `server/.env` from `server/.env.example` and fill in the SMTP details.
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

## Updating later

- Frontend change: `npm run build`, then re-upload `dist/` contents.
- API change: upload the changed `server/` files and restart the app in Application Manager.
