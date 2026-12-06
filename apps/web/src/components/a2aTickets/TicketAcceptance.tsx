import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  A2aTicketError,
  type A2aTicket,
  type A2aTicketReview,
  type EnvironmentId,
} from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { T, Var, useGT } from "gt-react";
import { useState } from "react";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { approveTicket, rejectTicket, ticketPreview } from "./ticketState";

const isTicketError = Schema.is(A2aTicketError);

export function AcceptanceConflict({
  conflict,
}: {
  conflict: Extract<A2aTicketReview, { kind: "conflict" }>;
}) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive-foreground"
    >
      <p className="font-semibold">
        <T>Merge stopped because of conflicts.</T>
      </p>
      <p>
        <T>Resolve the conflicting changes before accepting this delivery.</T>
      </p>
      {conflict.files.length > 0 ? (
        <ul className="list-inside list-disc font-mono text-xs">
          {conflict.files.map((path) => (
            <li key={path} className="wrap-anywhere">
              {path}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function TicketAcceptance({
  ticket,
  environmentId,
  mayApprove,
  close,
}: {
  ticket: A2aTicket;
  environmentId: EnvironmentId;
  mayApprove: boolean;
  close: () => void;
}) {
  const gt = useGT();
  const query = ticketPreview({ environmentId, input: { id: ticket.id } });
  const result = useAtomValue(query);
  const refresh = useAtomRefresh(query);
  const canApprove = useAtomValue(approveTicket.permissionAtom(environmentId));
  const canReject = useAtomValue(rejectTicket.permissionAtom(environmentId));
  const approve = useAtomCommand(approveTicket);
  const reject = useAtomCommand(rejectTicket);
  const snapshot = AsyncResult.getOrElse(result, () => null);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(
    ticket.acceptance?.kind === "conflict" ? ticket.acceptance : null,
  );
  const deliveryCommit = ticket.delivery?.commit;
  const canMerge =
    snapshot !== null &&
    result._tag === "Success" &&
    !result.waiting &&
    !snapshot.truncated &&
    snapshot.deliveryCommit === deliveryCommit;

  async function submitApproval() {
    if (busy || !canMerge || snapshot === null) return;
    setBusy(true);
    setError(null);
    const response = await approve({
      environmentId,
      input: {
        id: ticket.id,
        deliveryCommit: snapshot.deliveryCommit,
        targetCommit: snapshot.targetCommit,
      },
    });
    setBusy(false);
    if (response._tag === "Success") {
      if (response.value.kind === "conflict") setConflict(response.value);
      else close();
      return;
    }
    const cause = squashAtomCommandFailure(response);
    setError(
      isTicketError(cause) && cause.reason === "stale-review"
        ? gt`The branch changed. Refresh the diff before approving again.`
        : gt`Could not merge the delivery. Check the repository and refresh the diff.`,
    );
  }

  async function submitRejection() {
    const note = reason?.trim();
    if (busy || !note || deliveryCommit === undefined) return;
    setBusy(true);
    setError(null);
    const response = await reject({
      environmentId,
      input: { id: ticket.id, deliveryCommit, reason: note },
    });
    setBusy(false);
    if (response._tag === "Success") {
      close();
      return;
    }
    const cause = squashAtomCommandFailure(response);
    setError(
      isTicketError(cause) && (cause.reason === "busy" || cause.reason === "occupied")
        ? gt`Wait until the agent and assigned files are available before requesting changes.`
        : gt`Could not request changes. Refresh the ticket and try again.`,
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup data-collaboration-theme="" className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            <T>Review delivery</T>
          </DialogTitle>
          <DialogDescription>{ticket.title}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {conflict ? <AcceptanceConflict conflict={conflict} /> : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
          {result._tag === "Initial" ? (
            <p role="status" className="text-sm">
              <T>Loading branch diff…</T>
            </p>
          ) : null}
          {result._tag === "Failure" ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              <T>Could not load the branch diff.</T>
            </p>
          ) : null}
          {snapshot ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  <T>
                    Changes relative to <Var>{snapshot.targetBranch}</Var>
                  </T>
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    refresh();
                    setError(null);
                  }}
                >
                  <T>Refresh diff</T>
                </Button>
              </div>
              {snapshot.truncated ? (
                <p role="alert" className="text-sm">
                  <T>The diff exceeds the preview size limit. Review a smaller delivery.</T>
                </p>
              ) : null}
              <pre
                className="max-h-96 overflow-auto rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-xs leading-relaxed"
                tabIndex={0}
                aria-label={gt`Branch diff`}
              >
                {snapshot.patch || gt`No content changes.`}
              </pre>
            </>
          ) : null}
          {reason !== null ? (
            <div className="space-y-2">
              <Label htmlFor="a2a-rejection-reason">
                <T>Reason for rejection</T>
              </Label>
              <Textarea
                id="a2a-rejection-reason"
                rows={3}
                value={reason}
                maxLength={2000}
                disabled={busy}
                onChange={(event) => setReason(event.currentTarget.value)}
              />
            </div>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            <T>Close</T>
          </Button>
          {canReject && reason === null ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => setReason("")}>
              <T>Request changes</T>
            </Button>
          ) : null}
          {canReject && reason !== null ? (
            <Button
              type="button"
              variant="destructive"
              disabled={busy || reason.trim().length === 0}
              onClick={() => void submitRejection()}
            >
              <T>Reject delivery</T>
            </Button>
          ) : null}
          {mayApprove && canApprove && reason === null ? (
            <Button
              type="button"
              disabled={busy || !canMerge}
              onClick={() => void submitApproval()}
            >
              <T>Approve and merge</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
