# Phase 2 API
See backend/src/openapi.json for the route contract. All routes below are under /api/v1. Send JSON and an Origin equal to APP_ORIGIN for every write. Retain both cookies and include credentials in browser requests.

1. POST /auth/register with name, email and password. POST /auth/login with email and password. GET /auth/me returns the signed-in profile.
2. POST /businesses with name and optional phone, address and gstin. GET /businesses accepts page, limit, q and sort. GET /businesses/{id} includes settings and role. PATCH updates the profile and optional locale.
3. POST /businesses/{id}/invitations with email and role. Sign in as the invited email and POST /auth/accept-invitation with token. GET /businesses/{id}/members lists members. PATCH or DELETE /businesses/{id}/members/{userId} changes role or removes a non-owner.
4. POST /auth/refresh to rotate cookies. POST /auth/logout to revoke the current refresh session.
5. POST /auth/forgot-password with email. POST /auth/reset-password with token and password. Missing email configuration returns 503.
6. GET /health checks process availability. GET /ready checks Business table access.

Errors include error.code. Expect 400 for validation, 401 for invalid sessions, 403 for denied permissions or origins, 404 for hidden businesses, 409 for conflicts and 429 for rate limits.
