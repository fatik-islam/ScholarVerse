# ScholarVerse operations

Canonical production URL: [https://scholarverse.syedfatikislam.com/](https://scholarverse.syedfatikislam.com/)

## Release order

1. Create and wait for an InsForge backup: `npx @insforge/cli backups create --name pre-scholarverse-release --wait`.
2. Apply pending migrations: `npx @insforge/cli db migrations up --all`.
3. Confirm the `scholarverse-documents` bucket exists and is private.
4. Configure web and compute secrets from `.env.example`; never use placeholder values.
5. Deploy Redis, ClamAV, the ingestion API and worker with a shared temporary volume, then deploy the web app.
6. Check `/healthz` on ingestion and `https://scholarverse.syedfatikislam.com/api/health` on the web application before sending traffic.

## Backup and rollback

- Create a named backup before every schema migration and verify it appears in `npx @insforge/cli backups list`.
- Application rollback is a redeploy of the last known-good Git revision.
- The production-readiness migration is additive. Do not remove its functions or rate-limit table while the corresponding web release is active.
- If a data rollback is required, stop writes first, restore the named InsForge backup, then redeploy the matching application revision. A restore overwrites current project data.

## Secret rotation

- Rotate `INGESTION_SERVICE_TOKEN`, `INGESTION_CALLBACK_TOKEN`, and `RATE_LIMIT_SALT` independently with cryptographically random values.
- Update the worker and web environments in the same maintenance window. Deploy the callback token to the web first, then the worker; deploy the service token to the ingestion API first, then the web.
- Rotate InsForge API and anonymous keys through the InsForge CLI and update hosting environment variables immediately.

## Cleanup and retention

- Managed upload files are removed by the worker after both successful and failed jobs. A queue-enqueue failure is removed by the API.
- The ingestion service automatically removes managed files older than 24 hours when they are not referenced by a queued or active RQ job. Health probes and new ingestion requests trigger this sweep. Alert on continued growth under the shared ingestion volume.
- Remove rate-limit counter rows older than 48 hours during routine maintenance:

  ```sql
  DELETE FROM rate_limit_counters
  WHERE updated_at < timezone('utc', now()) - interval '48 hours';
  ```

- Keep retrieval events according to the institution's analytics/privacy policy and document that retention period before onboarding users.

## Observability

- Web request events are emitted as JSON and include request IDs, retrieval latency, hit count, and outcome.
- Ingestion health reports Redis reachability and queue depth.
- Web health reports database, configured ingestion, and configured inference dependencies. A required dependency failure returns HTTP 503.
