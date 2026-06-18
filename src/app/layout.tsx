import os from "node:os";
import type { Metadata } from "next";
import { Archivo, JetBrains_Mono } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { dataDir } from "@/lib/storage/paths";
import { getStorage } from "@/lib/storage";
import "./globals.css";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Resume Reforged",
  description: "Resume as code — tailor one source of truth into one-page PDFs.",
};

// The shell reads the data dir on every request to render the drawer tree.
export const dynamic = "force-dynamic";

function displayDir(dir: string): string {
  const home = os.homedir();
  return dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir;
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const storage = await getStorage();
  const groups = await storage.listGroups();
  const drawerGroups = await Promise.all(
    groups.map(async (group) => {
      const [apps, baseYaml] = await Promise.all([
        storage.listApplications(group.slug),
        storage.getBaseYaml(group.slug),
      ]);
      return {
        slug: group.slug,
        name: group.name,
        hasBase: baseYaml !== null,
        apps: apps.map((app) => ({ slug: app.slug, label: app.company })),
      };
    }),
  );

  return (
    <html
      lang="en"
      className={`dark ${archivo.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <AppShell groups={drawerGroups} dataDirLabel={displayDir(dataDir())}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
