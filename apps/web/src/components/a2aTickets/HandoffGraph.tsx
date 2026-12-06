import styles from "./collaboration.module.css";
import { T, useGT } from "gt-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Handoff, HandoffRelation } from "./collaborationModel";

const COLORS: Record<Handoff["kind"], string> = {
  dispatched: "#128AFA",
  delivered: "#4FB3FF",
  "needs-materials": "#FFC93F",
  failed: "#FF8FAB",
  approved: "#4FB3FF",
  rejected: "#FFC93F",
  conflict: "#FF8FAB",
};
const PULSE_MS = 3000;
const WIDTH = 640;
const ROW = 47;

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Drive the SVG pulses for recent events and release the frame loop on unmount.
  useEffect(() => {
    if (reduced || !svg.current || document.hidden) return;
    const now = Date.now();
    const lastEvents = new Map(relations.map(({ id, events }) => [id, events[0]?.at]));
    const pulses = Array.from(svg.current.querySelectorAll<SVGPathElement>("path[data-relation]"))
      .map((path) => ({
        path,
        age: now - Date.parse(lastEvents.get(path.dataset.relation ?? "") ?? ""),
      }))
      .filter(({ age }) => age >= 0 && age < PULSE_MS)
      .slice(0, 4)
      .flatMap(({ path, age }) => {
        const dot = path.nextElementSibling;
        return dot instanceof SVGCircleElement
          ? [{ path, dot, age, length: path.getTotalLength() }]
          : [];
      });
    if (pulses.length === 0) return;
    const started = performance.now();
    let frame = 0;
    function clear() {
      cancelAnimationFrame(frame);
      for (const { path, dot } of pulses) {
        path.removeAttribute("data-pulsing");
        dot.removeAttribute("transform");
      }
    }
    function animate(tick: number) {
      let running = false;
      for (const { path, dot, age, length } of pulses) {
        const elapsed = tick - started + age;
        if (elapsed >= PULSE_MS) {
          path.removeAttribute("data-pulsing");
          dot.removeAttribute("transform");
          continue;
        }
        running = true;
        const { x, y } = path.getPointAtLength((elapsed / PULSE_MS) * length);
        path.setAttribute("data-pulsing", "");
        dot.setAttribute("transform", `translate(${x} ${y})`);
      }
      if (running) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    document.addEventListener("visibilitychange", clear);
    return () => {
      document.removeEventListener("visibilitychange", clear);
      clear();
    };
  }, [reduced, relations]);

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
                onClick={() => setSelectedId(relation.id)}
                onKeyDown={(input) => {
                  if (input.key === "Enter" || input.key === " ") {
                    input.preventDefault();
                    setSelectedId(relation.id);
                  }
                }}
                style={{ color: COLORS[event.kind] }}
              >
                <path d={path} className={styles.pathHit} />
                <path className={styles.path} d={path} data-relation={relation.id} />
                <circle className={styles.pulse} r="4" />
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
                  <rect className={styles.mapNode} y="-16" width="160" height="32" rx="11" />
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
        <h3>
          <T>Recent exchanges</T>
        </h3>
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
