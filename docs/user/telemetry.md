# Diagnostics

This build keeps server traces and logs on the host by default. Its desktop, web, and server runtimes omit the T3 product analytics and Connect client diagnostic exporters.

## Agent feedback

Feedback submission is disabled in this build. Use `t3 feedback list [--json]` to read existing reports from an installation that previously enabled Agent feedback.

## Agent activity for mobile notifications

**Settings → Sharing & access → Publish agent activity** controls publication of project and thread titles, model names, and turn status to the T3 Connect relay for [mobile notifications and live activities](./mobile-notifications.md). Publication is off by default. A hosted Connect account or tunnel can collect its own service diagnostics.

## Export diagnostics to your own OpenTelemetry receiver

In **Settings → Maintenance → Diagnostics**, enter your OTLP HTTP endpoints, save, and restart the server. Use **Test** to verify connectivity. The receiver can see the traces, metrics, and logs you choose to export.

`T3CODE_OTLP_*_URL` and standard `OTEL_EXPORTER_OTLP_*` environment variables override saved endpoints. For authentication and protobuf, set `T3CODE_OTLP_HEADERS` and `T3CODE_OTLP_PROTOCOL=http/protobuf`, or use the standard `OTEL_EXPORTER_OTLP_*` equivalents.
