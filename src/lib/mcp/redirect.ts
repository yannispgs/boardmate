/**
 * Where the authorization page sends the account back to the client: its
 * registered redirect URI, with the answer (`code` or `error`, and `state`)
 * added to the query it already has. Only ever called with a URI checked
 * against the client's registration — never one taken on trust.
 */
export function clientRedirect(
  redirectUri: string,
  params: Record<string, string | undefined>,
): string {
  const url = new URL(redirectUri);

  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(name, value);
    }
  }

  return url.toString();
}
