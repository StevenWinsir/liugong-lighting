import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  Clock,
  type LucideIcon,
} from "lucide-react";
import {
  deliverableWorkflow,
  fileWorkflow,
  inquiryWorkflow,
  invoiceWorkflow,
  projectWorkflow,
  quoteWorkflow,
} from "@/config/workflow";
import { Badge, type Tone } from "../ui/badge";

/** 状态的含义决定颜色和图标，两者始终同时出现。 */
const looks = {
  idle: { tone: "neutral", icon: CircleDashed },
  active: { tone: "info", icon: CircleDot },
  waiting: { tone: "warning", icon: Clock },
  paused: { tone: "neutral", icon: CirclePause },
  done: { tone: "success", icon: CircleCheck },
  rejected: { tone: "danger", icon: Ban },
  ended: { tone: "neutral", icon: Ban },
} as const satisfies Record<string, { tone: Tone; icon: LucideIcon }>;

type Look = keyof typeof looks;

const workflows = {
  inquiry: inquiryWorkflow,
  quote: quoteWorkflow,
  project: projectWorkflow,
  deliverable: deliverableWorkflow,
  file: fileWorkflow,
  invoice: invoiceWorkflow,
};

type Workflows = typeof workflows;

/** 新增状态时漏写这里会在类型检查时报错。 */
const stateLooks: { [K in keyof Workflows]: Record<keyof Workflows[K], Look> } = {
  inquiry: {
    new: "active",
    evaluating: "active",
    awaiting_info: "waiting",
    quoted: "waiting",
    won: "done",
    closed: "ended",
    invalid: "ended",
  },
  quote: {
    draft: "idle",
    sent: "waiting",
    accepted: "done",
    rejected: "rejected",
    expired: "ended",
    superseded: "ended",
    voided: "ended",
  },
  project: {
    pending: "idle",
    in_progress: "active",
    paused: "paused",
    delivered: "waiting",
    completed: "done",
    terminated: "ended",
  },
  deliverable: {
    drafting: "active",
    in_review: "waiting",
    changes_requested: "rejected",
    approved: "done",
  },
  file: {
    pending: "idle",
    verifying: "active",
    available: "done",
    rejected: "rejected",
    discarded: "ended",
  },
  invoice: {
    pending: "waiting",
    issued: "done",
    voided: "ended",
  },
};

export function StatusBadge<K extends keyof Workflows>({
  kind,
  state,
}: {
  kind: K;
  state: keyof Workflows[K];
}) {
  const { tone, icon: Icon } = looks[stateLooks[kind][state]];
  const workflow: Record<PropertyKey, { label: string }> = workflows[kind];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden className="size-4" />
      {workflow[state]?.label}
    </Badge>
  );
}
