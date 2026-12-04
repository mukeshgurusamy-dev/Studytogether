# Deploying StudyTogether on Cloudflare Free Tier (₹0)

## 1. Authenticate Wrangler
```bash
npx wrangler login
```

## 2. Create D1 Database & R2 Bucket
```bash
cd apps/worker
npx wrangler d1 create studytogether-db
npx wrangler r2 bucket create studytogether-media
```
Copy the `database_id` printed by `d1 create` into `apps/worker/wrangler.toml`, then apply the schema remotely:
```bash
npx wrangler d1 migrations apply studytogether-db --remote
```

## 3. Set Production JWT Secret & Deploy Worker
```bash
npx wrangler secret put JWT_SECRET
npm run deploy
```

## 4. Deploy React PWA to Cloudflare Pages
```bash
cd ../..
npm run build:web
npx wrangler pages deploy apps/web/dist --project-name studytogether
```

## 5. Free-Tier Guardrails Enforced in Code
* **Max participants per room:** 15
* **Max active materials:** 3 PDFs (≤ 20 MB), 5 Images (≤ 5 MB), 1 Video (≤ 50 MB)
* **Max recording length:** 60 minutes (30s self-contained chunks to R2)
* **R2 lifecycle rule:** Set a 7-day object expiration rule in Cloudflare Dashboard → R2 → `studytogether-media` → Settings → Object lifecycle rules.
