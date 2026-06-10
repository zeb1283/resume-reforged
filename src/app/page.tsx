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
      <div className="flex gap-2">
        <Button render={<Link href="/source" />}>Source material</Button>
        <Button variant="outline" render={<Link href="/settings" />}>
          Settings
        </Button>
        <Button variant="outline" render={<Link href="/preview" />}>
          PDF preview
        </Button>
      </div>
    </main>
  );
}
