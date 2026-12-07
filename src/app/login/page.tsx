import type { Metadata } from "next";

import { CenteredCard } from "@/components/CenteredCard";

import { LoginForm } from "./_components/LoginForm";

export const metadata: Metadata = {
  title: "Connexion — Boardmate",
};

export default async function LoginPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ error?: string; next?: string }>;
}>) {
  const { error, next } = await searchParams;
  const initialError =
    error === "link"
      ? "Ce lien a expiré ou n'est plus valide. Demande-toi un nouveau lien."
      : undefined;

  return (
    <CenteredCard
      title="Boardmate"
      subtitle="Connecte-toi pour accéder à tes soirées jeux."
    >
      <LoginForm initialError={initialError} next={next} />
    </CenteredCard>
  );
}
