import type { Metadata } from "next";

import { ErrorScreen } from "@/components/ErrorScreen";

export const metadata: Metadata = {
  title: "Page introuvable — Boardmate",
};

/** An address that leads nowhere, or a page `notFound()` turned away. */
export default function NotFound() {
  return <ErrorScreen message="Page introuvable." />;
}
