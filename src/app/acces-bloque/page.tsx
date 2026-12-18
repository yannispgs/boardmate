import type { Metadata } from "next";

import { CenteredCard } from "@/components/CenteredCard";

export const metadata: Metadata = {
  title: "Accès bloqué — Boardmate",
};

/**
 * What a blocked IP sees instead of any page (the proxy rewrites every
 * request to here) and after a sign-in attempt from it. Says nothing about
 * why: the owner knows, the visitor need not.
 */
export default function BlockedPage() {
  return (
    <CenteredCard title="Boardmate">
      <p className="text-center">
        Accès bloqué. Si tu penses que c'est une erreur, contacte
        l'administrateur de Boardmate.
      </p>
    </CenteredCard>
  );
}
