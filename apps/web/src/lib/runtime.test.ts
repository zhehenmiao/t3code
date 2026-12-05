import { afterEach, expect, it, vi } from "@effect/vitest";
import { withRelayClientTracing } from "@t3tools/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Tracer from "effect/Tracer";
import "./runtime";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps local tracing available without exporting official relay diagnostics", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_URL", "https://telemetry.example.test/v1/traces");
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_DATASET", "relay-test");
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_TOKEN", "test-token");
  vi.stubGlobal("window", { desktopBridge: { getRelayTelemetryEnabled: () => true } });
  const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchFn);
  const { runtime } = await import("./runtime");
  const { setDelegate } = await import("../observability/clientTracer");
  const spans: Array<string> = [];
  setDelegate(
    Tracer.make({
      span(options) {
        spans.push(options.name);
        return new Tracer.NativeSpan(options);
      },
    }),
  );

  try {
    await runtime.runPromise(
      Effect.void.pipe(Effect.withSpan("relay.operation"), withRelayClientTracing),
    );
    expect(spans).toContain("relay.operation");
  } finally {
    setDelegate(null);
    await runtime.dispose();
  }
  expect(fetchFn).not.toHaveBeenCalled();
});
