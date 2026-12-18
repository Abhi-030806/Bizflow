# Architecture
Vite serves a React SPA. React Router maps the dashboard and future modules. Local state owns transient controls. TanStack Query loads sample transactions. Replace its query function with a REST client later. Keep shared client state in Zustand only when needed.
Planned server is a modular Node/Express TypeScript monolith using Prisma and PostgreSQL. No server runs in Phase 1.
Phase 2 adds backend/src/server.ts for local startup, app.ts for middleware and routing, business.ts for membership-scoped Prisma operations and http.ts for response and error handling.
Phase 2 uses Express middleware, Prisma and PostgreSQL. src/auth.ts manages database-backed sessions. src/server.ts injects SMTP delivery. AccountLink.tsx handles incoming invitation and reset links.
