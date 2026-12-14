// One address for the website: www.mychamaa.com (and the old chamaa.pages.dev) forward permanently to
// https://mychamaa.com with the same path, so search engines see a single copy of every page.
interface Ctx { request: Request; next: () => Promise<Response> }

export const onRequest = async ({ request, next }: Ctx): Promise<Response> => {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  if (host === 'www.mychamaa.com' || host === 'chamaa.pages.dev') {
    url.protocol = 'https:';
    url.hostname = 'mychamaa.com';
    url.port = '';
    return Response.redirect(url.toString(), 301);
  }
  return next();
};
