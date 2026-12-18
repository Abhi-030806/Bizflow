# BizFlow
Responsive shop dashboard for Indian small businesses. All records are examples. See [progress](docs/PROGRESS.md) and [roadmap](docs/ROADMAP.md).

With Node 26 and npm 11 in PowerShell run

    cd frontend
    npm.cmd ci
    npm.cmd run dev

Open the local URL printed by Vite. Search invoices in the header or change the sales report period. No credentials or database needed.

## Phase 2 backend
From the repository root with PostgreSQL 17 command-line tools on PATH, run the isolated verification without configuring credentials.

    cd backend
    npm.cmd ci
    npm.cmd run generate
    npm.cmd test
    npm.cmd run test:isolated

For persistent development use a dedicated empty local PostgreSQL database and a role that owns its schema. Copy backend/.env.example to backend/.env if absent. Set DATABASE_URL for that database, URL-encoding the password. Generate an independent JWT_SECRET locally with the following command and keep it private.

    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

POSTGRES_PASSWORD is only used by the optional Compose service. Avoid running Compose on an occupied port. Configure SMTP_URL and MAIL_FROM to deliver email. From backend run

    npm.cmd run migrate
    npm.cmd run dev

Use http://localhost:4000/api/v1/openapi.json and http://localhost:4000/api/v1/ready. Run the frontend on http://localhost:5173 in another terminal for emailed links. Use the same hostname for both. Set VITE_API_URL to override the API origin. The dashboard remains a sample view.
