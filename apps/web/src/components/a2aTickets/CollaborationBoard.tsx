import { T, useGT, useLocale } from "gt-react";
import { ArrowUpRightIcon, GitBranchIcon } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import styles from "./collaboration.module.css";
import { lanes, type Lane, type TicketBoard } from "./collaborationModel";
import { TicketStatus } from "./TicketBoardSettings";
import { Button } from "../ui/button";

const initialLimit = 8;

export function useLaneLabels() {
  const gt = useGT();
  return {
    draft: gt`Drafts`,
    active: gt`In progress`,
    attention: gt`Blocked`,
    review: gt`In review`,
    done: gt`Closed`,
  };
}

function LaneTickets({
  lane,
  entries,
  label,
  reduced,
  onTicket,
}: {
  lane: Lane;
  entries: TicketBoard[Lane];
  label: string;
  reduced: boolean;
  onTicket: (id: string) => void;
}) {
  const heading = useId();
  const gt = useGT();
  const locale = useLocale();
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" });
  const [now, setNow] = useState(Date.now);
  const [limit, setLimit] = useState(initialLimit);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh elapsed time for visible tickets.
  useEffect(() => {
    if (entries.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [entries.length]);

  function elapsed(at: string) {
    const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / 60_000);
    if (minutes >= 1440) return relative.format(-Math.floor(minutes / 1440), "day");
    if (minutes >= 60) return relative.format(-Math.floor(minutes / 60), "hour");
    return minutes > 0 ? relative.format(-minutes, "minute") : gt`Just now`;
  }

  return (
    <section aria-labelledby={heading} className={styles.lane} data-lane={lane}>
      <h3 id={heading} className={styles.laneHeading}>
        <span className={styles.laneDot} aria-hidden />
        <span>{label}</span>
        <span className={styles.count}>{entries.length}</span>
      </h3>
      {entries.length === 0 ? (
        <p className={styles.laneEmpty}>
          <T>No tickets</T>
        </p>
      ) : (
        <ul className={styles.ticketList}>
          {entries.slice(0, limit).map(({ ticket, enteredAt }) => (
            <motion.li key={ticket.id} {...(reduced ? {} : { layoutId: ticket.id })}>
              <button type="button" className={styles.ticket} onClick={() => onTicket(ticket.id)}>
                <span className={styles.ticketIdentity}>
                  <code>#{ticket.id.slice(3, 11)}</code>
                  <ArrowUpRightIcon size={13} aria-hidden />
                </span>
                <span className={styles.ticketTitle}>{ticket.title}</span>
                <span className={styles.ticketRepo}>
                  <GitBranchIcon size={12} aria-hidden />
                  <span>
                    {ticket.repository.split(/[\\/]/).filter(Boolean).at(-1) ?? ticket.repository}
                  </span>
                </span>
                <span className={styles.ticketMeta}>
                  <span className={styles.ticketAssignee}>{ticket.assigneeName}</span>
                  <time dateTime={enteredAt}>{elapsed(enteredAt)}</time>
                </span>
                {ticket.acceptance?.kind === "conflict" ? (
                  <span data-collaboration-status="" data-status="failed">
                    <T>Merge conflict</T>
                  </span>
                ) : lane === "attention" ||
                  ticket.status === "cancelled" ||
                  ticket.status === "submitted" ? (
                  <TicketStatus status={ticket.status} />
                ) : null}
              </button>
            </motion.li>
          ))}
        </ul>
      )}
      {entries.length > limit ? (
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + initialLimit)}>
          <T>Show more</T>
        </Button>
      ) : null}
    </section>
  );
}

export function CollaborationBoard({
  board,
  focusedLane,
  layout,
  reduced,
  onTicket,
}: {
  board: TicketBoard;
  focusedLane: Lane | undefined;
  layout: "board" | "list";
  reduced: boolean;
  onTicket: (id: string) => void;
}) {
  const gt = useGT();
  const labels = useLaneLabels();
  const listOrder: readonly Lane[] = ["attention", "review", "active", "draft", "done"];
  const visible = focusedLane
    ? [focusedLane]
    : layout === "list"
      ? listOrder.filter((lane) => board[lane].length > 0)
      : lanes;
  return (
    <LayoutGroup>
      <div
        className={styles.lanes}
        data-layout={layout}
        data-focused={Boolean(focusedLane)}
        aria-label={gt`Ticket workflow`}
      >
        {visible.map((lane) => (
          <LaneTickets
            key={lane}
            lane={lane}
            label={labels[lane]}
            entries={board[lane]}
            reduced={reduced}
            onTicket={onTicket}
          />
        ))}
      </div>
    </LayoutGroup>
  );
}
