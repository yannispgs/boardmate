"use server";

import { redirect } from "next/navigation";

import { mayUseConnector } from "@/lib/mcp/access";
import { createClient } from "@/lib/supabase/server";

/**
 * The account's answer on the consent page, handed to Supabase Auth, which
 * sends the client back with a code (approve) or an `access_denied` (deny).
 *
 * The right is checked again here and not only on the page: the form is
 * anybody's to post, and an account that lost `mcp.use` while the page sat
 * open has nothing left to approve.
 */
export async function decideAuthorization(formData: FormData): Promise<void> {
  const authorizationId = formData.get("authorization_id");
  const decision = formData.get("decision");

  if (typeof authorizationId !== "string" || authorizationId === "") {
    redirect("/oauth/consent");
  }

  const supabase = await createClient();
  const approve = decision === "approve" && (await mayUseConnector(supabase));
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(authorizationId)
    : await supabase.auth.oauth.denyAuthorization(authorizationId);

  if (error || !data) {
    redirect(
      `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}&error=decision`,
    );
  }

  // redirect() throws NEXT_REDIRECT — must stay outside any try/catch.
  redirect(data.redirect_url);
}
