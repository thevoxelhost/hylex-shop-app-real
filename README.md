# HYLEX Pay
Payment submission, manual verification and admin panel (`/admin`) for hylex.shop.

## Deploy
1. Create a PostgreSQL database (for example on neon.tech) and copy its connection string.
2. Create a Web Service (for example on render.com) from this repository.
   - Build command: `npm ci && npm run build`
   - Start command: `npm start`
   - Environment: `DATABASE_URL`, `ADMIN_PASSWORD` (12+ characters, unique)
3. Open `/admin`, add your payment accounts under Payment methods and enable them.

## Android
Set `GATEWAY_URL` in `android-app/app/build.gradle.kts`, then run the "Build Android APK" workflow under GitHub Actions.

## Local development
`npm install`, then `ADMIN_PASSWORD=... npm run dev`. Without DATABASE_URL a temporary in-memory database is used.
