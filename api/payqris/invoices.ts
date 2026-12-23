import { handlePayqrisCreateInvoice } from '../../src/backend/routes/payqris';
import { corsHeaders } from '../../src/backend/utils';

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  return handlePayqrisCreateInvoice(
    request,
    url,
    typeof process !== 'undefined' ? (process.env as any) : undefined
  );
}
