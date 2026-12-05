import { handleSyncRequest } from '../../api/prestoSync.ts';

interface PagesContext {
  request: Request;
}

export const onRequestOptions = async (context: PagesContext): Promise<Response> =>
  handleSyncRequest(context.request);

export const onRequestPost = async (context: PagesContext): Promise<Response> =>
  handleSyncRequest(context.request);
