import { handleHealthRequest } from '../../api/prestoSync.ts';

interface PagesContext {
  request: Request;
}

export const onRequestOptions = async (context: PagesContext): Promise<Response> =>
  handleHealthRequest(context.request);

export const onRequestGet = async (context: PagesContext): Promise<Response> =>
  handleHealthRequest(context.request);
