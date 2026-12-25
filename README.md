# Web Creations

Thanks for visiting Web Creations.

## Project

This is a static HTML, CSS and JavaScript website with an Android WebView mirror. The pages use local assets and system fonts, with no front-end package dependencies.

The homepage, services, portfolio, honest review policy, privacy page, sitemap, robots file and custom 404 page are in the project root. Keep the matching files under `app/src/main/assets` in sync when changing the Android app.

## Run locally

Requires Node.js 18 or newer. No npm packages are required.

```powershell
npm start
```

Open the website at `http://localhost:3000`, the private activity dashboard at `http://localhost:3000/dashboard`, and the review policy at `http://localhost:3000/reviews.html`.

The Node server stores aggregate daily page views, navigation/action clicks and review-submission counts in `data/activity.json`. It does not store visitor IP addresses, identities or review text. Analytics is enabled on localhost; a non-local deployment stays disabled unless its event API is configured. Only add `data-analytics="enabled"` to the `<html>` element after that deployment has a working `/api/events` endpoint. This local Node backend is not automatically available on Cloudflare Workers or Pages.

## Contact form status

The enquiry form validates its fields and opens a pre-filled draft in the visitor's email app. The visitor must review and press Send. Automatic server-side delivery is not configured yet; no success message claims that a message has been sent.

## Cloudflare

The public website is deployed as static assets to the `sweet-dream-4028` Cloudflare Worker. After signing in to the correct Cloudflare account, deploy from the project root:

```powershell
npx wrangler login
npx wrangler deploy
```

`wrangler.jsonc` serves the project-root website files; `.assetsignore` keeps the private activity dashboard, Node backend, Android project files and local configuration out of the public Worker. The local `server.js` analytics backend requires Node.js and is not deployed to Cloudflare. Do not enable analytics on the Worker unless a matching event API has been configured.

A Cloudflare-specific contact endpoint needs an email provider and its server-side configuration. The current contact form deliberately falls back to the visitor's email app until an email delivery provider is chosen and configured.

The canonical URL and sitemap currently use the observed `sweet-dream-4028.webcreations445.workers.dev` address. Update those values if a custom domain is configured.

For local analytics on a network host, set `HOST=0.0.0.0`, set `ANALYTICS_ADMIN_PASSWORD` to a strong password of at least 16 characters, use HTTPS and configure persistent storage for `data/activity.json`. The dashboard and analytics API require HTTP Basic authentication when a password is configured.