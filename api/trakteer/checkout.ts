import { handleTrakteerCheckout } from '../../src/backend/routes/trakteer';
import { corsHeaders } from '../../src/backend/utils';

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleTrakteerCheckout(request, typeof process !== 'undefined' ? (process.env as any) : undefined);
}
