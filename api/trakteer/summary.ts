import { handleTrakteerSummary } from '../../src/backend/routes/trakteer';
import { corsHeaders } from '../../src/backend/utils';

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  return handleTrakteerSummary(request, url, typeof process !== 'undefined' ? (process.env as any) : undefined);
}
