/**
 * Hand-written Supabase types matching supabase/migrations. Regenerate with
 * `npx supabase gen types typescript --project-id <id>` once a project is linked; keep names identical.
 */

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Activity = "speaking" | "listening" | "shadowing" | "expressions" | "recall";
export type SessionStatus = "planned" | "active" | "paused" | "completed" | "abandoned";
export type Skill =
  | "speaking_fluency"
  | "listening_comprehension"
  | "pronunciation"
  | "vocabulary_activation"
  | "grammar_accuracy"
  | "naturalness"
  | "response_speed";
export type MistakeSeverity = "error" | "unnatural" | "optional" | "acceptable_informal";
export type MistakeCategory = "grammar" | "vocabulary" | "unnatural_phrasing" | "style" | "pronunciation" | "discourse";
export type VocabKind = "expression" | "phrasal_verb" | "idiom" | "collocation" | "slang" | "reaction" | "sentence_pattern";
export type MasteryStatus = "new" | "learning" | "reviewing" | "mastered";

export type Profile = {
  id: string;
  display_name: string | null;
  native_language: string;
  target_accent: string;
  current_level: "A1" | "A2" | "B1" | "B2" | "C1" | "C2";
  target_level: "B2" | "C1" | "C2";
  daily_goal_minutes: number;
  persian_support_level: number;
  timezone: string;
  audio_retention_consent: boolean;
  audio_consent_at: string | null;
  conversation_preferences: Json;
  created_at: string;
  updated_at: string;
};

export type LearningSession = {
  id: string;
  user_id: string;
  session_date: string;
  kind: "daily" | Activity;
  status: SessionStatus;
  plan: Json;
  topic: string | null;
  started_at: string | null;
  ended_at: string | null;
  active_seconds: number;
  voice_provider: string | null;
  voice_model: string | null;
  provider_session_id: string | null;
  is_simulated: boolean;
  created_at: string;
  updated_at: string;
};

export type SessionActivity = {
  id: string;
  session_id: string;
  user_id: string;
  activity: Activity;
  position: number;
  planned_seconds: number;
  active_seconds: number;
  status: "pending" | "active" | "paused" | "completed" | "skipped";
  last_resumed_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ConversationTurn = {
  id: string;
  session_id: string;
  user_id: string;
  turn_index: number;
  speaker: "user" | "coach";
  text: string;
  started_ms: number | null;
  ended_ms: number | null;
  response_latency_ms: number | null;
  created_at: string;
};

export type SessionFeedback = {
  id: string;
  session_id: string;
  user_id: string;
  summary: string;
  scores: Json;
  report: Json;
  schema_version: number;
  model: string | null;
  created_at: string;
};

export type Mistake = {
  id: string;
  user_id: string;
  session_id: string | null;
  category: MistakeCategory;
  severity: MistakeSeverity;
  original_text: string;
  corrected_text: string;
  natural_alternative: string | null;
  explanation: string;
  explanation_fa: string | null;
  practice_exercise: string | null;
  pattern_key: string;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  created_at: string;
};

export type Vocabulary = {
  id: string;
  user_id: string;
  expression: string;
  kind: VocabKind;
  meaning: string;
  meaning_fa: string | null;
  example: string | null;
  context: string | null;
  register: "formal" | "neutral" | "informal" | "slang";
  difficulty: "B1" | "B2" | "C1" | "C2";
  source: "conversation" | "listening" | "expressions" | "shadowing" | "manual";
  source_session_id: string | null;
  learned_at: string;
  mastery_status: MasteryStatus;
  active_use_count: number;
  failed_use_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ReviewSchedule = {
  id: string;
  user_id: string;
  vocabulary_id: string | null;
  mistake_id: string | null;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  lapses: number;
  due_at: string;
  last_reviewed_at: string | null;
  last_grade: number | null;
  created_at: string;
  updated_at: string;
};

export type SkillAssessment = {
  id: string;
  user_id: string;
  session_id: string | null;
  skill: Skill;
  score: number;
  method: "transcript_analysis" | "listening_quiz" | "pronunciation_transcription_match" | "recall_review" | "timing_measurement";
  confidence: "low" | "medium" | "high";
  sample_size: number;
  evidence: Json;
  assessed_at: string;
};

export type DailyProgress = {
  id: string;
  user_id: string;
  progress_date: string;
  speaking_seconds: number;
  listening_seconds: number;
  shadowing_seconds: number;
  expressions_seconds: number;
  recall_seconds: number;
  total_seconds: number;
  goal_seconds: number;
  created_at: string;
  updated_at: string;
};

export type LearningGoal = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  skill: string | null;
  target_value: number | null;
  status: "active" | "achieved" | "archived";
  target_date: string | null;
  created_at: string;
  updated_at: string;
};

export type ListeningExercise = {
  id: string;
  user_id: string;
  session_id: string | null;
  source_id: string;
  source_title: string;
  source_url: string | null;
  source_license: string;
  attribution: string;
  is_synthetic: boolean;
  level: number;
  transcript: string | null;
  questions: Json;
  answers: Json;
  score: number | null;
  misunderstandings: Json;
  playback_rate: number;
  replays: number;
  used_transcript: boolean;
  started_at: string;
  completed_at: string | null;
};

export type PronunciationAttempt = {
  id: string;
  user_id: string;
  session_id: string | null;
  target_text: string;
  focus_feature: string;
  recognized_text: string | null;
  match_ratio: number | null;
  measured_by: "transcription_match" | "ai_audio_review" | "self_assessment";
  feedback: Json;
  self_rating: number | null;
  audio_path: string | null;
  created_at: string;
};

export type LearningMemory = {
  id: string;
  user_id: string;
  memory_type:
    | "recurring_mistake"
    | "difficult_sound"
    | "weak_vocab_area"
    | "listening_difficulty"
    | "preference"
    | "recent_topic"
    | "mastered_expression"
    | "assessment_note";
  content: string;
  key: string;
  weight: number;
  source_session_id: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UsageLog = {
  id: string;
  user_id: string;
  provider: string;
  operation: string;
  model: string | null;
  session_id: string | null;
  units: Json;
  estimated_cost_usd: number | null;
  status: "ok" | "error" | "rejected";
  error_code: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, "id">;
      learning_sessions: Table<LearningSession, "user_id" | "session_date">;
      session_activities: Table<SessionActivity, "session_id" | "user_id" | "activity" | "position" | "planned_seconds">;
      conversation_turns: Table<ConversationTurn, "session_id" | "user_id" | "turn_index" | "speaker" | "text">;
      session_feedback: Table<SessionFeedback, "session_id" | "user_id" | "summary" | "report">;
      mistakes: Table<
        Mistake,
        "user_id" | "category" | "severity" | "original_text" | "corrected_text" | "explanation" | "pattern_key"
      >;
      vocabulary: Table<Vocabulary, "user_id" | "expression" | "kind" | "meaning">;
      review_schedule: Table<ReviewSchedule, "user_id">;
      skill_assessments: Table<SkillAssessment, "user_id" | "skill" | "score" | "method">;
      daily_progress: Table<DailyProgress, "user_id" | "progress_date">;
      learning_goals: Table<LearningGoal, "user_id" | "title">;
      listening_exercises: Table<
        ListeningExercise,
        "user_id" | "source_id" | "source_title" | "source_license" | "attribution" | "level"
      >;
      pronunciation_attempts: Table<PronunciationAttempt, "user_id" | "target_text" | "focus_feature" | "measured_by">;
      learning_memory: Table<LearningMemory, "user_id" | "memory_type" | "content" | "key">;
      usage_logs: Table<UsageLog, "user_id" | "provider" | "operation">;
    };
    Views: { [_ in never]: never };
    Functions: {
      record_practice_time: {
        Args: { p_session_id: string; p_activity: Activity; p_seconds: number };
        Returns: number;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
