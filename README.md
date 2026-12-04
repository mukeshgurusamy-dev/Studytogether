# StudyTogether

> **"Open your notes with a friend. Point at the exact thing you don't understand. Work it out together, and keep the explanation."**

StudyTogether is a **freedom-first collaborative study room PWA** built with **React 19 + TypeScript** and a **Cloudflare Workers + D1 + SQLite Durable Objects + R2** backend.

Unlike traditional meeting tools where hosts can silence chat, gate Q&A, and lock down downloads, StudyTogether separates **presentation & shared-board editing control** from **student learning rights**:
- **Everyone admitted can ask & reply immediately** in every mode (PDF, Whiteboard, Image, Video, Screen Share) — with **anonymous asking** and **asker-controlled resolution** (*"I understand now"*).
- **Private `My Notes` scratchpad** stored locally in IndexedDB, even in read-only mode.
- **6-character case-sensitive room passcode + Waiting Room admission** (`Admit` / `Decline`), plus live `Can edit` toggles enforced immediately by the Durable Object WebSocket server.
- **1–4 Panel Creator Grid** supporting up to **3 PDFs**, **5 Images**, **1 Synchronized Video** (with timestamped Q&A), **Live WebRTC Screen Share**, and **chunked `MediaRecorder` session recording** to R2.
- **Early-Departure Snapshots & Client-Side Export:** Leave anytime and download annotated PDFs, Q&A, private notes, and recording segments up to your exact departure sequence (`pdf-lib` + `jszip` in-browser).

---

## Architecture

| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| **Frontend & PWA** | React 19, TypeScript, Vite, Tailwind CSS, `vite-plugin-pwa`, `idb`, Zustand | Homepage, Demo Room, 1–4 Panel Grid, Offline `My Notes` & question outbox |
| **Zero-Lag Ink & PDF** | `perfect-freehand`, `rbush`, `pdfjs-dist` (local Vite worker) | 120Hz `useRef`/`rAF` dual-canvas drawing, $O(\log n)$ spatial culling, virtualized PDFs |
| **Client-Side Export** | `pdf-lib`, `jszip` (lazy-loaded) | Bakes vector ink + Q&A into PDFs and bundles ZIPs in the browser (0 Worker CPU cost) |
| **Edge API & Auth** | Cloudflare Workers, Hono, Zod, `jose`, WebCrypto PBKDF2 | Creator auth, rate-limited 6-char passcode checks, R2 uploads/downloads, WS upgrade |
| **Real-Time & State** | SQLite Durable Objects (`RoomDO`) + WebSocket Hibernation, D1 | Server-sequenced (`seq`) ops, live `canEdit` enforcement, waiting room, WebRTC signaling |
| **Object Storage** | Cloudflare R2 | PDFs, images, videos, and 30s WebM recording segments (7-day retention) |

---

## Monorepo Structure

```text
studytogether/
├── DESIGN.md              # Design tokens, typography, and anti-slop rules
├── packages/shared/       # Shared Zod schemas, WS protocol, limits, and Vitest tests
├── apps/worker/           # Cloudflare Worker (Hono + D1 + SQLite RoomDO + R2)
└── apps/web/              # React 19 Vite PWA
```

---

## Run Locally

### 1. Install Dependencies
```bash
npm install
```

### 2. Apply Local D1 Migration & Start Worker
```bash
cd apps/worker
npx wrangler d1 migrations apply studytogether-db --local
cd ../..
npm run dev:worker
```

### 3. Start the React PWA
```bash
npm run dev:web
```
Open `http://localhost:5173` (or `http://localhost:5173/demo` for the instant interactive demo room).

### 4. Verify Tests, Types & Production Build
```bash
npm test
npm run typecheck
npm run build:web
```
