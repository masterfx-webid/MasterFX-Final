export interface Env {
  AUTH_SESSION_SECRET?: string;
  AI_SESSION_SECRET?: string;
  DEATCODE_SESSION_SECRET?: string;
  JOURNAL_SESSION_SECRET?: string;
  VPS_CREDENTIAL_SECRET?: string;
  GEMINI_API_KEY?: string;
  APP_URL?: string;
  MRPC_API_KEY?: string;
  PAYQRIS_API_KEY?: string;
  PAYQRIS_WEBHOOK_SECRET?: string;
  TOKENKODING_API_KEY?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_ZONE_ID?: string;
  CLOUDFLARE_WORKER_NAME?: string;
  CLOUDFLARE_PLAN_TYPE?: string;
  CLOUDFLARE_USAGE_LIMIT?: string;
  CLOUDFLARE_R2_ACCESS_KEY_ID?: string;
  CLOUDFLARE_R2_SECRET_ACCESS_KEY?: string;
  CLOUDFLARE_R2_ENDPOINT?: string;
  COMMUNITY_SPECIAL_CODE?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  DEFAULT_VPS_HOST?: string;
  DEFAULT_VPS_PORT?: string;
  DEFAULT_VPS_TOKEN?: string;
  POSTGRES_URL?: string;
  DATABASE_URL?: string;
  POSTGRES_HOST?: string;
  POSTGRES_PORT?: string;
  POSTGRES_DATABASE?: string;
  POSTGRES_USER?: string;
  POSTGRES_PASSWORD?: string;
  POSTGRES_SSL?: string;
  POSTGRES_CA_CERT?: string;
  HYPERDRIVE?: {
    connectionString: string;
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  AUTH_KV?: {
    get: (key: string, type?: 'text' | 'json') => Promise<any>;
    put: (key: string, value: string) => Promise<void>;
  };
  PAYQRIS_KV?: {
    get: (key: string, type?: 'text' | 'json') => Promise<any>;
    put: (key: string, value: string) => Promise<void>;
  };
  COMMUNITY_KV?: {
    get: (key: string, type?: 'text' | 'json') => Promise<any>;
    put: (key: string, value: string) => Promise<void>;
  };
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
  [key: string]: any;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<any>): void;
  passThroughOnException(): void;
}

export interface EventContext<Env, P extends string, Data> {
  request: Request;
  functionPath: string;
  waitUntil: (promise: Promise<any>) => void;
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  env: Env;
  params: Record<P, string | string[]>;
  data: Data;
}

export type PagesFunction<
  Env = unknown,
  P extends string = string,
  Data extends Record<string, unknown> = Record<string, unknown>
> = (context: EventContext<Env, P, Data>) => Response | Promise<Response>;

export type ApiRouteHandler = (
  req: Request,
  url: URL,
  env?: Env,
  ctx?: any
) => Promise<Response | null>;
