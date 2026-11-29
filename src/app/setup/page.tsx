import { CheckCircle2, CircleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { getSetupStatus } from "@/lib/server-env";

export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
  await connection(); // reflect env changes without relying on a build-time snapshot
  const items = getSetupStatus();
  const ready = isSupabaseConfigured();
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Finish setting up English Fluency OS</h1>
        <p className="text-sm text-muted-foreground">
          Add these environment variables (locally in <code>.env.local</code>, on Vercel under Project → Settings →
          Environment Variables), then restart or redeploy. Secrets stay on the server.
        </p>
      </div>
      <Card className="gap-0 divide-y p-0">
        {items.map((item) => (
          <div key={item.name} className="flex items-start gap-3 p-4">
            {item.configured ? (
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            ) : (
              <CircleAlert className="mt-0.5 size-5 shrink-0 text-warning" />
            )}
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all text-sm font-medium">{item.name}</code>
                <Badge variant={item.configured ? "success" : "warning"}>{item.configured ? "Set" : "Missing"}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{item.purpose}</p>
            </div>
          </div>
        ))}
      </Card>
      <Card>
        <CardTitle>Database</CardTitle>
        <CardDescription>
          Apply <code>supabase/migrations</code> to your project (Supabase SQL editor, or <code>npx supabase db push</code>).
          It creates every table with Row Level Security, so only you can read your learning data.
        </CardDescription>
      </Card>
      {ready ? (
        <Button asChild size="lg">
          <Link href="/login">Continue to sign in</Link>
        </Button>
      ) : null}
    </main>
  );
}
