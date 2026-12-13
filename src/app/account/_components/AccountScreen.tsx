"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { sectionHeadingClass } from "@/components/ui";
import { ClaudeSection } from "./ClaudeSection";
import { DevicesSection } from "./DevicesSection";
import { EmailSection } from "./EmailSection";
import { JournalSection } from "./JournalSection";
import { RolesSection } from "./RolesSection";

/** « Mon compte »: the sections, top to bottom. */
export function AccountScreen({ email }: Readonly<{ email: string }>) {
  // Changing the address replaces the sessions: the device list is read again.
  const router = useRouter();
  const [emailChanges, setEmailChanges] = useState(0);

  return (
    <div className="flex flex-col gap-8">
      <Section title="Adresse e-mail">
        <EmailSection
          email={email}
          onChanged={() => {
            setEmailChanges(n => n + 1);
            // « Plus » shows the address too, and reads it from the server.
            router.refresh();
          }}
        />
      </Section>
      <Section title="Rôles">
        <RolesSection />
      </Section>
      <Section title="Appareils">
        <DevicesSection key={emailChanges} />
      </Section>
      <Section title="Connexions Claude">
        <ClaudeSection />
      </Section>
      <Section title="Journal">
        {/* An address change writes to the journal: read it again too. */}
        <JournalSection key={emailChanges} />
      </Section>
    </div>
  );
}

function Section({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={sectionHeadingClass}>{title}</h2>
      {children}
    </section>
  );
}
