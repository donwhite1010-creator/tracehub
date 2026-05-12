export type AppId = "workbench" | "bookplm" | "gametrain" | (string & {});
export type Env = "dev" | "staging" | "prod";

export type EventProps = Record<string, string | number | boolean | null>;

export interface EventContext {
  url?: string;
  path?: string;
  referrer?: string;
  title?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  screen?: string;
  viewport?: string;
  locale?: string;
  tz?: string;
  ua_brief?: string;
  app_version?: string;
  build_id?: string;
  env?: Env;
}

export interface TrackEvent {
  app_id: AppId;
  anonymous_id: string;
  user_id?: string | null;
  session_id: string;
  session_seq: number;
  event_name: string;
  event_props?: EventProps;
  context: EventContext;
  ts: number;
  server_ts?: number;
}

export const PII_FIELD_BLACKLIST = [
  "email",
  "phone",
  "mobile",
  "name",
  "fullname",
  "first_name",
  "last_name",
  "password",
  "passwd",
  "secret",
  "token",
  "access_token",
  "refresh_token",
  "id_card",
  "idcard",
  "ssn",
] as const;

export const MAX_PROPS_KEYS = 20;
export const MAX_PROP_VALUE_LEN = 200;
export const SESSION_IDLE_MS = 30 * 60 * 1000;
