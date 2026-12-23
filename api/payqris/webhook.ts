import { handlePayqrisWebhook } from '../../src/backend/routes/payqris';
import { corsHeaders } from '../../src/backend/utils';

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export async function POST(request: Request): Promise<Response> {
  return handlePayqrisWebhook(
    request,
    typeof process !== 'undefined' ? (process.env as any) : undefined
  );
}
