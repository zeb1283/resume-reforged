import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Resume Reforged</h1>
      <p className="text-muted-foreground">
        Resume as code. The dashboard arrives in a later milestone — for now,
        configure your API key in settings.
      </p>
      <div>
        <Button render={<Link href="/settings" />}>Settings</Button>
      </div>
    </main>
  );
}
