# tables

Entity relationships for the Phase 1 schema. Companion to [init.md](./init.md) —
the DDL there is authoritative; this is the picture of it.

## Phase 1

```mermaid
erDiagram
    auth_users ||--|| profiles : "is"

    organizations ||--o{ branches : "owns"
    organizations ||--o{ profiles : "employs"
    organizations ||--o{ students : "owns"
    organizations ||--o{ guardians : "owns"

    profiles ||--o{ profile_branches : "works at"
    branches ||--o{ profile_branches : "staffed by"

    students ||--o{ student_branches : "enrolled at"
    branches ||--o{ student_branches : "hosts"

    students ||--o{ student_guardians : "cared for by"
    guardians ||--o{ student_guardians : "responsible for"

    organizations {
        uuid id PK
        text name
        text slug UK
        text status "active / suspended"
        text plan "unused until billing"
        bool billing_exempt "first school is true"
        text timezone "IANA"
        text currency "ISO 4217"
        text locale "BCP 47"
        text default_country
    }

    auth_users {
        uuid id PK "Supabase-managed"
        text email "login credential"
    }

    profiles {
        uuid id PK "= auth.users.id"
        uuid organization_id FK "null only for platform_admin"
        text first_name
        text middle_name
        text last_name
        text phone_no "contact"
        text email "contact, not login"
        text role "platform_admin / admin / staff"
        text status "active / inactive"
    }

    branches {
        uuid id PK
        uuid organization_id FK
        text branch_name "unique per org"
        text phone_no
        text email
        text line_1
        text line_2
        text city_town
        text province
        text zip_code
        text country
    }

    profile_branches {
        uuid profile_id PK "also FK"
        uuid branch_id PK "also FK"
        uuid organization_id FK "shared by both FKs"
    }

    students {
        uuid id PK
        uuid organization_id FK
        text first_name
        text middle_name
        text last_name
        text phone_no
        date birthdate
        text school
        timestamptz deleted_at "soft delete"
    }

    guardians {
        uuid id PK
        uuid organization_id FK
        text first_name
        text middle_name
        text last_name
        text phone_no "phone or email required"
        text email
        text line_1
        text line_2
        text city_town
        text province
        text zip_code
        text country
        timestamptz deleted_at "soft delete"
    }

    student_branches {
        uuid id PK "referenced by Phase 6 tables"
        uuid organization_id FK "shared by both FKs"
        uuid student_id FK
        uuid branch_id FK
        text status "active / inactive / transferred"
        date enrolled_at
    }

    student_guardians {
        uuid student_id PK "also FK"
        uuid guardian_id PK "also FK"
        uuid organization_id FK "shared by both FKs"
        text relationship "mother / father / grandparent / sibling / guardian / other"
        bool is_primary "at most one true per student"
    }
```

Reading the crow's feet: `||` is exactly one, `o{` is zero or more. Every
`o{` above is a real one-to-many — a school with no branches yet, or a student
with no guardian on file, are both valid states.

The two many-to-many relationships are the ones that motivated join tables:

- **students ↔ branches** — a student can attend multiple branches of the same
  school, and each branch has many students. Enrollment state lives on the join
  row.
- **students ↔ guardians** — siblings share a parent, and a child can have
  several guardians. Storing guardians one-to-many would duplicate the parent
  per child and let their phone number drift out of sync.

`profiles ↔ branches` is many-to-many for the same reason: a music teacher can
work at two locations, while a front-desk hire usually has one row.

## How the tenant boundary is enforced

An ER diagram can't show this, and it's the part of the schema most likely to be
"simplified" by someone who doesn't know why it's there.

Every join table carries **one** `organization_id` column that **both** of its
foreign keys use:

```mermaid
graph TD
    SB["student_branches<br/>(student_id, branch_id, organization_id)<br/>one organization_id column"]
    S["students<br/>unique (id, organization_id)"]
    B["branches<br/>unique (id, organization_id)"]

    SB -->|"FK (student_id, organization_id)"| S
    SB -->|"FK (branch_id, organization_id)"| B
```

To insert a row, both foreign keys must resolve — and because they read the same
`organization_id`, the student and the branch must belong to the same school.
Linking School A's student to School B's branch isn't rejected by application
code; it's **not representable**. Same pattern on `student_guardians` and
`profile_branches`.

This is what the `unique (id, organization_id)` constraints on `students`,
`branches`, `guardians`, and `profiles` exist for. They look redundant next to a
primary key on `id` alone. They are not — dropping them breaks every composite
foreign key above, and with no RLS in this project, that constraint set is the
only isolation guarantee that doesn't depend on application code being correct.

## Phase 6 (planned, not built)

Sketched to confirm Phase 1 won't need rework. Not designed yet — cardinalities
here are intent, not commitments.

```mermaid
erDiagram
    student_branches ||--o{ class_enrollments : "takes"
    student_branches ||--o{ payments : "owes"
    student_branches ||--o{ attendance : "recorded for"

    profile_branches ||--o{ classes : "teaches"
    branches ||--o{ classes : "hosts"

    classes ||--o{ class_sessions : "scheduled as"
    classes ||--o{ class_enrollments : "has roster"
    class_sessions ||--o{ attendance : "records"

    classes {
        uuid id PK
        uuid teacher_id FK "composite FK to profile_branches"
        uuid branch_id FK "composite FK to profile_branches"
        text name
    }

    class_sessions {
        uuid id PK
        uuid class_id FK
        timestamptz starts_at "rendered in org timezone"
        int duration_minutes
    }

    attendance {
        uuid id PK
        uuid class_session_id FK
        uuid enrollment_id FK "student_branches.id"
        text status "present / absent / excused"
    }

    class_enrollments {
        uuid id PK
        uuid class_id FK
        uuid enrollment_id FK "student_branches.id"
    }

    payments {
        uuid id PK
        uuid enrollment_id FK "student_branches.id"
        numeric amount
        text currency "from org settings"
    }
```

Two things this sketch confirms about the Phase 1 schema:

- **Everything hangs off `student_branches.id`**, which is why enrollment has a
  surrogate key. "Student 5 was absent" is ambiguous in a multi-branch school;
  "enrollment 5 missed session 12" is exact, and a student attending two
  branches keeps separate balances at each.
- **`classes` points at `profile_branches`, not `profiles`.** Because
  `(profile_id, branch_id)` is that table's primary key, a composite FK on
  `(teacher_id, branch_id)` makes scheduling a teacher at a branch they don't
  work at impossible — the same trick as the tenant boundary, one level down.

## Not shown

`organization_active_students` — a view, not a table. Counts students with at
least one active enrollment, excluding soft-deleted, one per student across
branches. It exists so the billable number has a single definition before
anything depends on it.
