"use server";

import { redirect } from "next/navigation";

import { decideAuthorization, readAuthorizeRequest } from "@/lib/mcp/authorize";
import { createClient } from "@/lib/supabase/server";

/**
 * The account's answer on the authorization page: a code for the client
 * (approve) or an `access_denied` (deny), sent back to its redirect URI.
 * Everything — the client, the URI, the right — is checked again by
 * {@link decideAuthorization}: the form is anybody's to post.
 */
export async function decide(formData: FormData): Promise<void> {
  const request = readAuthorizeRequest(name => formData.get(name));
  const approve = formData.get("decision") === "approve";
  const url = await decideAuthorization(await createClient(), request, approve);

  // redirect() throws NEXT_REDIRECT — must stay outside any try/catch.
  redirect(url);
}
