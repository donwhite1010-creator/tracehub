export const CORE_EVENTS = [
  "page_view",
  "page_leave",
  "click",
  "form_submit",
  "api_call",
  "error",
  "identify",
] as const;

export const WORKBENCH_EVENTS = [
  "material_uploaded",
  "model_selected",
  "generation_started",
  "generation_finished",
  "result_downloaded",
  "feedback_submitted",
] as const;

export const BOOKPLM_EVENTS = [
  "login_success",
  "book_created",
  "kb_attached",
  "generation_job_started",
  "generation_job_finished",
  "review_action",
  "book_exported",
] as const;

export const GAMETRAIN_EVENTS = [
  "session_created",
  "group_joined",
  "round_decision_submitted",
  "screen_viewed",
  "session_ended",
] as const;

export const ALL_EVENTS = [
  ...CORE_EVENTS,
  ...WORKBENCH_EVENTS,
  ...BOOKPLM_EVENTS,
  ...GAMETRAIN_EVENTS,
] as const;

export type CoreEventName = (typeof CORE_EVENTS)[number];
export type WorkbenchEventName = (typeof WORKBENCH_EVENTS)[number];
export type BookplmEventName = (typeof BOOKPLM_EVENTS)[number];
export type GametrainEventName = (typeof GAMETRAIN_EVENTS)[number];

export type EventName =
  | CoreEventName
  | WorkbenchEventName
  | BookplmEventName
  | GametrainEventName
  | (string & {});
