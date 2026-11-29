import { ListeningLab } from "@/components/listening/listening-lab";
import { getViewer } from "@/lib/data/auth";

export const metadata = { title: "Listening Lab" };

export default async function ListeningPage() {
  await getViewer();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Listening Lab</h1>
        <p className="text-sm text-muted-foreground">Listen without the transcript first, answer, then find out what tripped you up.</p>
      </div>
      <ListeningLab />
    </div>
  );
}
