import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { BottomNav } from "@/components/BottomNav";
import { OfflineBanner } from "@/components/OfflineBanner";
import { SimulationBanner } from "@/components/SimulationBanner";
import { UpdateBanner } from "@/components/UpdateBanner";
import { BLOCKED_HEADER } from "@/lib/auth/blocked";
import { getMyPermissions } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { appleStartupImages } from "@/lib/pwa/assets";
import pkg from "../../package.json";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Boardmate",
  description: "Outils pour vos soirées jeux de société",
  appleWebApp: {
    capable: true,
    title: "Boardmate",
    statusBarStyle: "black-translucent",
    // Without these, an iPhone launching the installed application shows a
    // white screen until the first paint — a couple of seconds of nothing, all
    // of it spent on the round trip that checks the session.
    startupImage: appleStartupImages(),
  },
};

export const viewport: Viewport = {
  themeColor: "#4f46e5",
};

// Short commit hash of the deployed build, when running on Vercel.
const build = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
const version = build ? `v${pkg.version} · ${build}` : `v${pkg.version}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [user, permissions, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getMyPermissions(),
    headers(),
  ]);
  // A blocked IP sees « Accès bloqué » and nothing of the account around it,
  // whatever URL it asked for (see BLOCKED_HEADER).
  const blocked = requestHeaders.get(BLOCKED_HEADER) === "1";
  const signedIn = user !== null && !blocked;

  return (
    <html
      lang="fr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* The account is named for the drafts kept on the phone, each under its
          own (`useFormDraft`). */}
      <body
        data-account={signedIn ? user.id : undefined}
        className="min-h-full flex flex-col"
      >
        {/* On top of all the rest, open modals and drawers included: the page
            is older than the application it talks to. */}
        <UpdateBanner />
        {/* Above everything, on every screen: a lost network and a narrowed
            view have to be visible from wherever they are met. Each draws
            nothing when it has nothing to say. One sticky block, so that they
            stack instead of covering one another. The narrowed view is read
            with the account's session: signed out, there is none to ask for. */}
        <div className="sticky top-[var(--update-h)] z-40">
          <OfflineBanner />
          {signedIn ? <SimulationBanner /> : null}
        </div>
        {children}
        {signedIn ? (
          <BottomNav
            email={user.email ?? ""}
            canAdmin={permissions.includes("roles.read")}
            version={version}
          />
        ) : null}
      </body>
    </html>
  );
}
