import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const linkError = sp.error === "link";
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground">EF</span>
          <h1 className="text-2xl font-semibold tracking-tight">English Fluency OS</h1>
          <p className="text-sm text-muted-foreground">Your daily American English conversation partner.</p>
        </div>
        <Card>
          {linkError ? <p className="text-sm text-destructive">That sign-in link is invalid or expired. Please sign in again.</p> : null}
          <LoginForm next={next} />
        </Card>
      </div>
    </main>
  );
}
