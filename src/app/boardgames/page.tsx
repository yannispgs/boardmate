import type { Metadata } from "next";

import { BoardgamesManager } from "./_components/BoardgamesManager";

export const metadata: Metadata = {
  title: "Jeux — Boardmate",
};

export default function BoardgamesPage() {
  return (
    <main className="mx-auto flex h-screen-nav w-full max-w-2xl flex-col px-6">
      <BoardgamesManager />
    </main>
  );
}
