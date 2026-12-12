import { auth } from './firebase';

let memoryDesignerToken: string | null = null;

export function setDesignerToken(token: string | null): void {
  memoryDesignerToken = token;
}

export function getDesignerToken(): string | null {
  return memoryDesignerToken;
}

export async function authorizedFetch(
  input: string,
  init: RequestInit = {},
  forceTokenRefresh = false
): Promise<Response> {
  const user = auth.currentUser;
  const makeHeaders = async (refresh: boolean): Promise<Headers> => {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (user) {
      const token = await user.getIdToken(refresh);
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (memoryDesignerToken) {
      headers.set('X-Designer-Token', memoryDesignerToken);
    }
    return headers;
  };

  const firstRes = await fetch(input, {
    ...init,
    headers: await makeHeaders(forceTokenRefresh),
  });

  if (firstRes.status === 401 && user && !forceTokenRefresh) {
    return fetch(input, {
      ...init,
      headers: await makeHeaders(true),
    });
  }

  return firstRes;
}
