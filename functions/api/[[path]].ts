import { connect as cfTcpConnect } from 'cloudflare:sockets';
import { routeRequest } from '../../src/backend/router';
import { setCloudflareSocketConnector } from '../../src/backend/routes/vps';
import { Env, PagesFunction } from '../../src/backend/types';

setCloudflareSocketConnector(cfTcpConnect);

export const onRequest: PagesFunction<Env> = async (context) => {
  return routeRequest(context.request, context.env, context as any);
};
