# StreamSphere Git & Metadata Change Workflow (Assessment 10)

## Branching Strategy
- `main`: Protected release branch; requires passing CI (`backend-ci`, `python-media-ci`, `frontend-ci`, `docker-build`) and 1 peer approval.
- `develop`: Integration branch for upcoming features.
- `feat/<area>-<ticket>`, `fix/<area>-<ticket>`, `schema/<migration-name>`: Short-lived feature/schema branches.

## Protected Branch Configuration (GitHub Settings)
1. Enable **Require a pull request before merging** on `main` (minimum 1 approval).
2. Enable **Require status checks to pass before merging**: select `backend-ci`, `python-media-ci`, `frontend-ci`, `docker-build`.
3. Enable **Require linear history** and **Do not allow bypassing the above settings**.

## Schema & Media Pipeline Change Checklist
1. Edit `apps/backend/prisma/schema.prisma`.
2. Generate SQL migration (`npx prisma migrate dev --name <change>`).
3. Update `DATABASE_SCHEMA.md` ER diagram and table summary.
4. Run `npm test` (backend) and `pytest` (Python service) to verify contract compatibility.

## Release Notes (v1.0.0)
- Initialized monorepo with Next.js App Router frontend, Express + Prisma + BullMQ backend, and FastAPI Python media/recommendation service.
- Enforced server-side playback gateway entitlement re-validation, rotating refresh tokens, and RBAC across 5 roles.
