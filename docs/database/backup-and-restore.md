# Database Backup & Restore Procedures

## Backup (PostgreSQL)
Using Docker Compose:
```bash
docker compose exec postgres pg_dump -U streamsphere streamsphere | gzip > streamsphere_backup.sql.gz
```
Or via script (`DATABASE_URL` configured):
```bash
./infrastructure/scripts/backup-db.sh
```

## Restore (PostgreSQL)
```bash
gunzip -c streamsphere_backup.sql.gz | docker compose exec -T postgres psql -U streamsphere -d streamsphere
```
After restoring, verify Prisma migration alignment:
```bash
docker compose exec backend npx prisma migrate status
```
