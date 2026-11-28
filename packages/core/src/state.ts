/** Job state machine (SPEC §6.1). */
export const JOB_STATUSES = [
  "CREATED",
  "FUNDED",
  "DRAWING",
  "ASSIGNED",
  "COLLECTING",
  "COMMITTED",
  "REVEALED",
  "SCORING",
  "ESCALATED",
  "VERDICT",
  "SETTLING",
  "SETTLED",
  "INCONCLUSIVE",
  "CANCELLED",
  "REFUNDED",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

const TERMINAL: readonly JobStatus[] = ["SETTLED", "REFUNDED"];

const TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  CREATED: ["FUNDED"],
  FUNDED: ["DRAWING"],
  DRAWING: ["ASSIGNED", "INCONCLUSIVE"],
  ASSIGNED: ["COLLECTING"],
  COLLECTING: ["COMMITTED"],
  COMMITTED: ["REVEALED"],
  REVEALED: ["SCORING"],
  SCORING: ["VERDICT", "ESCALATED", "INCONCLUSIVE"],
  ESCALATED: ["DRAWING"],
  VERDICT: ["SETTLING"],
  SETTLING: ["SETTLED"],
  SETTLED: [],
  INCONCLUSIVE: ["REFUNDED"],
  CANCELLED: ["REFUNDED"],
  REFUNDED: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  // Operator safety stop: any non-terminal state can be cancelled.
  if (to === "CANCELLED") return !TERMINAL.includes(from) && from !== "CANCELLED";
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransition(from, to)) throw new Error(`Illegal job transition ${from} -> ${to}`);
}

export const isTerminal = (s: JobStatus): boolean => TERMINAL.includes(s);
