// Standard CORS Headers for full interoperability in Cloudflare Workers and browser clients
export function corsHeaders(contentType?: string, extraHeaders: Record<string, string> = {}): Record<string, string> {
  const base: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS, HEAD',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-MFX-Bridge, Range, Accept, x-journal-session-auth, x-vps-host, x-vps-port, x-vps-token, x-vps-userid, X-AI-Session, X-AI-Engine-Preference, X-MasterFX-AI-Provider, X-MasterFX-Model, X-Deatcode-Model, X-Deatcode-Session, Cache-Control, Pragma',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type, X-Cache, x-journal-mtapi-id',
  };
  if (contentType) {
    base['Content-Type'] = contentType;
  }
  return { ...base, ...extraHeaders };
}

export function isSameOriginRequest(req: Request): boolean {
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = (req.headers.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    const headerHost = (req.headers.get('host') || '').trim().toLowerCase();
    const urlHost = new URL(req.url).host.toLowerCase();
    return originHost === forwardedHost || originHost === headerHost || originHost === urlHost;
  } catch {
    return false;
  }
}

export function corsHeadersForRequest(
  req: Request,
  contentType = 'application/json; charset=utf-8',
  extraHeaders: Record<string, string> = {}
): Record<string, string> {
  const base = corsHeaders(contentType, extraHeaders);
  const origin = (req.headers.get('origin') || '').trim();
  if (origin && isSameOriginRequest(req)) {
    base['Access-Control-Allow-Origin'] = origin;
    base['Access-Control-Allow-Credentials'] = 'true';
    base['Vary'] = 'Origin';
  } else {
    delete base['Access-Control-Allow-Origin'];
  }
  return base;
}

const TRUSTED_MFX_HOSTNAMES = new Set<string>([
  'masterfx.web.id',
  'www.masterfx.web.id',
  '1mfx.my.id',
  '2mfx.my.id',
  '3mfx.my.id',
  '4mfx.my.id',
  'localhost',
  '127.0.0.1',
]);

export function isTrustedMasterFxRequestOrigin(req: Request): boolean {
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return isSameOriginRequest(req);
  if (isSameOriginRequest(req)) return true;
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return TRUSTED_MFX_HOSTNAMES.has(hostname);
  } catch {
    return false;
  }
}

export function corsHeadersForStatusReport(
  req: Request,
  contentType = 'application/json; charset=utf-8',
  extraHeaders: Record<string, string> = {}
): Record<string, string> {
  const base = corsHeaders(contentType, extraHeaders);
  const origin = (req.headers.get('origin') || '').trim();
  if (origin && isTrustedMasterFxRequestOrigin(req)) {
    base['Access-Control-Allow-Origin'] = origin;
    base['Vary'] = 'Origin';
  }
  return base;
}

export function getCorsHeaders(contentType = 'application/json; charset=utf-8', extraHeaders: Record<string, string> = {}): Headers {
  const headers = new Headers();
  const obj = corsHeaders(contentType, extraHeaders);
  for (const [key, value] of Object.entries(obj)) {
    headers.set(key, value);
  }
  return headers;
}

export function jsonResponse(
  data: any,
  status = 200,
  cacheControl = 'public, max-age=60',
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = getCorsHeaders('application/json; charset=utf-8', extraHeaders);
  if (cacheControl) {
    headers.set('Cache-Control', cacheControl);
  }
  return new Response(JSON.stringify(data), {
    status,
    headers,
  });
}

export function errorResponse(
  message: string,
  status = 500,
  details?: any
): Response {
  return jsonResponse(
    {
      status: 'error',
      message,
      ...(details ? { details } : {}),
    },
    status,
    'no-cache, no-store, must-revalidate'
  );
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Helper to safely extract string from TradingView values (which can be string or { title: "...", args: [...] })
export function extractTradingViewString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    let template = '';
    if (typeof val.title === 'string') {
      template = val.title;
    } else if (typeof val.text === 'string') {
      template = val.text;
    } else if (typeof val.name === 'string') {
      template = val.name;
    } else if (typeof val.title === 'object' && val.title !== null) {
      template = extractTradingViewString(val.title);
    } else if (typeof val.description === 'string') {
      template = val.description;
    } else if (typeof val.shortDescription === 'string') {
      template = val.shortDescription;
    }

    if (Array.isArray(val.args) && val.args.length > 0) {
      val.args.forEach((arg: any, index: number) => {
        const argStr = extractTradingViewString(arg);
        template = template.replace(new RegExp(`\\{${index}\\}`, 'g'), argStr);
      });
    }

    if (template) return template;
    if (val.label) return extractTradingViewString(val.label);
    if (val.value) return extractTradingViewString(val.value);
    return '';
  }
  return String(val);
}

// Convert TradingView AST Description to structured text and paragraphs
export function astToTextAndParagraphs(node: any): { fullText: string; paragraphs: string[] } {
  const paragraphs: string[] = [];

  function traverse(n: any): string {
    if (!n) return '';
    if (typeof n === 'string') return n;
    if (typeof n === 'object' && (n.title || n.args)) return extractTradingViewString(n);
    if (Array.isArray(n)) return n.map(traverse).join('');
    if (n.params && n.params.text) return extractTradingViewString(n.params.text);
    if (n.children) {
      const inner = n.children.map(traverse).join('');
      if (
        n.type === 'p' ||
        n.type === 'li' ||
        n.type === 'h1' ||
        n.type === 'h2' ||
        n.type === 'h3' ||
        n.type === 'blockquote'
      ) {
        const clean = inner.trim();
        if (clean.length > 0) {
          paragraphs.push(clean);
        }
      }
      return inner;
    }
    return '';
  }

  traverse(node);
  const fullText = paragraphs.join('\n\n');
  return { fullText, paragraphs };
}

export function isCloudflareWorkerRuntime(): boolean {
  return (
    typeof (globalThis as any).WebSocketPair !== 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers') ||
    typeof (globalThis as any).caches?.default !== 'undefined'
  );
}

export function isNodeRuntime(): boolean {
  return (
    !isCloudflareWorkerRuntime() &&
    typeof process !== 'undefined' &&
    typeof process.cwd === 'function' &&
    Boolean(process.versions?.node)
  );
}

export function getNodeBuiltinSync(modName: 'fs' | 'path'): any | null {
  if (!isNodeRuntime()) return null;
  try {
    const proc: any = process;
    if (typeof proc.getBuiltinModule === 'function') {
      return proc.getBuiltinModule(`node:${modName}`) || proc.getBuiltinModule(modName);
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getNodeBuiltin(modName: 'fs' | 'path'): Promise<any | null> {
  if (!isNodeRuntime()) return null;
  const syncMod = getNodeBuiltinSync(modName);
  if (syncMod) return syncMod;
  try {
    const spec = `node:${modName}`;
    return await import(/* @vite-ignore */ spec);
  } catch {
    return null;
  }
}
