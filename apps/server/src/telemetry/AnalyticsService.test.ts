import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { AnalyticsService, layer } from "./AnalyticsService.ts";

it.effect("refuses product events and feedback even with an explicit telemetry endpoint", () =>
  Effect.gen(function* () {
    const analytics = yield* AnalyticsService;
    assert.isFalse(yield* analytics.record("server.boot.heartbeat"));
    assert.isFalse(
      yield* analytics.record("agent.feedback", { expected: "private" }, { anonymous: true }),
    );
    yield* analytics.flush;
  }).pipe(
    Effect.provide(
      Layer.merge(
        layer,
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              T3CODE_TELEMETRY_ENABLED: "true",
              T3CODE_TELEMETRY_HOST: "http://127.0.0.1:1",
            },
          }),
        ),
      ),
    ),
  ),
);
