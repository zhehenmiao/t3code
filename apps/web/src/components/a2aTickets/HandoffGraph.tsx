import styles from "./collaboration.module.css";
import { T, useGT } from "gt-react";
import { RotateCwIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Button } from "../ui/button";
import type { Handoff, HandoffRelation } from "./collaborationModel";

const COLORS: Record<Handoff["kind"], string> = {
  dispatched: "var(--collab-active)",
  delivered: "var(--collab-done)",
  "needs-materials": "var(--collab-attention)",
  failed: "var(--collab-danger)",
  approved: "var(--collab-active)",
  rejected: "var(--collab-attention)",
  conflict: "var(--collab-danger)",
};
const PULSE_MS = 3000;
const WIDTH = 640;
const ROW = 58;

function graphPositions(relations: readonly HandoffRelation[], side: "coordinator" | "worker") {
  return Array.from(
    new Map(relations.map((relation) => [relation[side].id, relation[side]])).values(),
  );
}

export function HandoffGraph({
  relations,
  reduced,
  onTicket,
}: {
  relations: readonly HandoffRelation[];
  reduced: boolean;
  onTicket: (id: string) => void;
}) {
  const gt = useGT();
  const graphId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replay, setReplay] = useState<{ id: string; startedAt: number } | null>(null);
  const selected = relations.find(({ id }) => id === selectedId) ?? relations[0];
  const svg = useRef<SVGSVGElement>(null);
  const coordinators = graphPositions(relations, "coordinator");
  const workers = graphPositions(relations, "worker");
  const height = Math.max(coordinators.length, workers.length, 2) * ROW;
  const yAt = (index: number, count: number) => height / 2 + (index - (count - 1) / 2) * ROW;
  const left = new Map(coordinators.map(({ id }, index) => [id, yAt(index, coordinators.length)]));
  const right = new Map(workers.map(({ id }, index) => [id, yAt(index, workers.length)]));
  const labels = {
    dispatched: gt`Dispatched`,
    delivered: gt`Delivered`,
    "needs-materials": gt`Needs input`,
    failed: gt`Failed`,
    approved: gt`Accepted`,
    rejected: gt`Returned for changes`,
    conflict: gt`Merge conflict`,
  };
  const nameFor = (person: HandoffRelation["coordinator"]) =>
    person.name ??
    (person.id === "unknown-reviewer" ? gt`Reviewer unrecorded` : gt`Dispatcher unrecorded`);

  function activate(id: string) {
    setSelectedId(id);
    if (!reduced) setReplay({ id, startedAt: Date.now() });
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Drive the SVG pulses for recent events and release the frame loop on unmount.
  useEffect(() => {
    if (reduced || !svg.current || document.hidden) return;
    const now = Date.now();
    const lastEvents = new Map(relations.map(({ id, events }) => [id, events[0]?.at]));
    const pulses = Array.from(svg.current.querySelectorAll<SVGPathElement>("path[data-relation]"))
      .map((path) => {
        const id = path.dataset.relation ?? "";
        const eventTime = Date.parse(lastEvents.get(id) ?? "");
        return {
          path,
          age: now - (replay?.id === id ? Math.max(replay.startedAt, eventTime) : eventTime),
        };
      })
      .filter(({ age }) => age >= 0 && age < PULSE_MS)
      .slice(0, 4)
      .flatMap(({ path, age }) => {
        const stream = path.nextElementSibling?.firstElementChild;
        const light = stream?.nextElementSibling;
        return stream instanceof SVGPathElement && light instanceof SVGGElement
          ? [{ path, stream, light, age, length: path.getTotalLength() }]
          : [];
      });
    if (pulses.length === 0) return;
    const started = performance.now();
    let frame = 0;
    function clear() {
      cancelAnimationFrame(frame);
      for (const { path, stream, light } of pulses) {
        path.removeAttribute("data-pulsing");
        stream.removeAttribute("stroke-dashoffset");
        light.removeAttribute("transform");
      }
    }
    function animate(tick: number) {
      let running = false;
      for (const { path, stream, light, age, length } of pulses) {
        const elapsed = tick - started + age;
        if (elapsed >= PULSE_MS) {
          path.removeAttribute("data-pulsing");
          stream.removeAttribute("stroke-dashoffset");
          light.removeAttribute("transform");
          continue;
        }
        running = true;
        const distance = (elapsed / PULSE_MS) * length;
        const { x, y } = path.getPointAtLength(distance);
        const next = path.getPointAtLength(Math.min(length, distance + 1));
        const previous = path.getPointAtLength(Math.max(0, distance - 1));
        const rotation = (Math.atan2(next.y - previous.y, next.x - previous.x) * 180) / Math.PI;
        path.setAttribute("data-pulsing", "");
        stream.setAttribute("stroke-dashoffset", String(12 - (elapsed / PULSE_MS) * 100));
        light.setAttribute("transform", `translate(${x} ${y}) rotate(${rotation})`);
      }
      if (running) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    document.addEventListener("visibilitychange", clear);
    return () => {
      document.removeEventListener("visibilitychange", clear);
      clear();
    };
  }, [reduced, relations, replay]);

  if (!selected)
    return (
      <p className={styles.empty}>
        <T>No handoffs yet.</T>
      </p>
    );

  return (
    <>
      <div className={styles.map}>
        <div className={styles.mapLegend}>
          <span>
            <T>Dispatch & review</T>
          </span>
          <span>
            <T>Assignees</T>
          </span>
        </div>
        <svg ref={svg} viewBox={`0 0 ${WIDTH} ${height}`} aria-label={gt`Agent handoff relations`}>
          <defs>
            {Object.entries(COLORS).flatMap(([kind, color]) =>
              (["out", "back"] as const).map((direction) => (
                <linearGradient
                  key={`${kind}-${direction}`}
                  id={`${graphId}-${kind}-${direction}`}
                  gradientUnits="userSpaceOnUse"
                  x1={direction === "out" ? 171 : 469}
                  x2={direction === "out" ? 469 : 171}
                >
                  <stop offset="0" stopColor={color} stopOpacity="0.36" />
                  <stop offset="0.58" stopColor={color} stopOpacity="0.68" />
                  <stop offset="1" stopColor={color} />
                </linearGradient>
              )),
            )}
            <marker
              id={`${graphId}-arrow`}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="7"
              markerHeight="7"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M 2 1 L 7 4 L 2 7" fill="none" stroke="context-stroke" strokeWidth="1.25" />
            </marker>
          </defs>
          {relations.map((relation) => {
            const event = relation.events[0];
            const from = left.get(relation.coordinator.id);
            const to = right.get(relation.worker.id);
            const active = relation.id === selected.id;
            if (!event || from === undefined || to === undefined) return null;
            const path = event.towardWorker
              ? `M 170 ${from} C 285 ${from}, 355 ${to}, 470 ${to}`
              : `M 470 ${to} C 355 ${to}, 285 ${from}, 170 ${from}`;
            const source = event.towardWorker ? relation.coordinator : relation.worker;
            const destination = event.towardWorker ? relation.worker : relation.coordinator;
            return (
              <g
                key={relation.id}
                role="button"
                tabIndex={0}
                aria-label={`${nameFor(source)} → ${nameFor(destination)} · ${labels[event.kind]}`}
                aria-pressed={active}
                onClick={() => activate(relation.id)}
                onKeyDown={(input) => {
                  if (input.key === "Enter" || input.key === " ") {
                    input.preventDefault();
                    activate(relation.id);
                  }
                }}
                style={
                  {
                    color: COLORS[event.kind],
                    "--flow-stroke": `url(#${graphId}-${event.kind}-${event.towardWorker ? "out" : "back"})`,
                  } as CSSProperties
                }
              >
                <path d={path} className={styles.pathHit} />
                <path
                  className={styles.path}
                  d={path}
                  data-relation={relation.id}
                  markerEnd={`url(#${graphId}-arrow)`}
                />
                <g className={styles.pulse} aria-hidden>
                  <path
                    className={styles.pulseStream}
                    d={path}
                    pathLength="100"
                    strokeDasharray="12 100"
                  />
                  <g>
                    <ellipse className={styles.pulseHalo} cx="-2" rx="9" ry="5" />
                    <circle className={styles.pulseHead} r="2.8" />
                  </g>
                </g>
              </g>
            );
          })}
          {(
            [
              ["coordinator", coordinators, left],
              ["worker", workers, right],
            ] as const
          ).map(([side, participants, positions]) =>
            participants.map((person) => {
              const x = side === "coordinator" ? 0 : 480;
              const name = nameFor(person);
              return (
                <g
                  key={`${side}:${person.id}`}
                  transform={`translate(${x},${positions.get(person.id)})`}
                >
                  <title>{name}</title>
                  <rect
                    className={styles.mapNode}
                    data-related={selected[side].id === person.id}
                    y="-16"
                    width="160"
                    height="32"
                    rx="9"
                  />
                  <text className={styles.mapLabel} x="12" dominantBaseline="central">
                    {name.length > 21 ? `${name.slice(0, 20)}…` : name}
                  </text>
                </g>
              );
            }),
          )}
        </svg>
      </div>
      <section className={styles.history} aria-label={gt`Recent exchanges`}>
        <div className={styles.historyHeading}>
          <h3>
            <T>Recent exchanges</T>
          </h3>
          {reduced ? null : (
            <Button size="sm" variant="ghost" onClick={() => activate(selected.id)}>
              <RotateCwIcon aria-hidden />
              <T>Replay handoff</T>
            </Button>
          )}
        </div>
        <ol>
          {selected.events.slice(0, 12).map((event) => {
            const from = event.towardWorker ? selected.coordinator : selected.worker;
            const to = event.towardWorker ? selected.worker : selected.coordinator;
            return (
              <li key={`${event.ticket.id}:${event.at}:${event.kind}`}>
                <span
                  className={styles.historyKind}
                  style={{ "--event-color": COLORS[event.kind] } as CSSProperties}
                >
                  {labels[event.kind]}
                </span>
                <div>
                  <p>
                    {nameFor(from)} → {nameFor(to)}
                  </p>
                  <button type="button" onClick={() => onTicket(event.ticket.id)}>
                    {event.ticket.title}
                  </button>
                </div>
                <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
