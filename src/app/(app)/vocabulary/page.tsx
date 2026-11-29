import { BookOpen } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Vocabulary" };

export default function VocabularyPage() {
  return (
    <PhaseNotice icon={BookOpen} title="Expression library" phase={4} points={[
      "Expressions, phrasal verbs, idioms, collocations, reactions, sentence patterns.",
      "Meaning, example, context, register, difficulty, mastery, and evidence of active use.",
      "Adaptive spaced repetition that prioritizes items you fail to use correctly.",
    ]} />
  );
}
