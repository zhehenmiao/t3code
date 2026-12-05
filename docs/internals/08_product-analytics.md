# Product analytics

The fork keeps the product analytics [service interface](../../apps/server/src/telemetry/AnalyticsService.ts) so that upstream instrumentation can be merged without restoring event delivery. Its production layer rejects records without buffering, initializing an install ID, or accepting an ingestion endpoint. The fork also omits the official relay trace exporter from the server, CLI, and Web runtime used by desktop. The legacy desktop IPC and server capability report relay tracing as disabled.

The functional Connect paths still carry the data required for linking, tunnels, optional activity notifications, and webhooks. The operator's [local observability and OTLP configuration](../operations/04_observability.md) remain independent of those paths and of product analytics.
