import { handleCloudflareUsage } from '../../src/backend/routes/cloudflareAnalytics';
import { Env, ExecutionContext } from '../../src/backend/types';

export default async function handler(req: Request, env?: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  return handleCloudflareUsage(req, url, env, ctx);
}
