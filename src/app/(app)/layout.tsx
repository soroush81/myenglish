import { LogOut } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell
      footer={
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">
            <LogOut /> Sign out
          </Button>
        </form>
      }
    >
      {children}
    </AppShell>
  );
}
