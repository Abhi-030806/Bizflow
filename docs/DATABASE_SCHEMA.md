# Proposed relational model
Businesses own products, customers, suppliers, invoices, purchases and expenses. Memberships connect users to businesses. Invoice lines reference products and preserve sale prices. Link payments to invoices and stock movements to source documents. Review monetary precision, uniqueness and transaction boundaries before migrations. No tables created.

## Phase 2 initial migration
Generated under backend/prisma/migrations. Pending application. A composite primary key prevents duplicate memberships. Restrict deletes and use archivedAt to exclude inactive businesses.

```mermaid
erDiagram
  User ||--o{ BusinessMember : joins
  Business ||--o{ BusinessMember : has
  Business ||--o| BusinessSettings : configures
```
AuditLog references a required User actor and an optional Business. Business creation writes business.created in the same Prisma nested write as the owner and settings. The second migration is pending application.

## Authentication
User has many RefreshSession records and one optional reset digest and expiry. Business has many Invitation records with a unique business and email pair. Reissuing an invitation replaces its digest. The auth migration follows foundation and audit.
