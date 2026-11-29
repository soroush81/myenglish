/** Conversation scenarios Alex rotates through. Real-life, adult, B2+ material; no textbook dialogues. */
export type Topic = { id: string; category: string; opener: string };

export const TOPICS: Topic[] = [
  { id: "friends-new-city", category: "Making friends", opener: "how people actually make friends as adults, especially after moving to a new country" },
  { id: "small-talk-coffee", category: "Small talk", opener: "the art of small talk, starting with what the learner did this weekend" },
  { id: "career-pivot", category: "Career", opener: "a career decision the learner is weighing, or one they're glad they made" },
  { id: "remote-work", category: "Work", opener: "whether remote work is making people better or worse at their jobs" },
  { id: "ai-jobs", category: "Technology", opener: "which jobs AI will really change in the next five years, and which it won't" },
  { id: "phone-habits", category: "Technology", opener: "phone habits, doomscrolling, and whether anyone has really fixed theirs" },
  { id: "startup-pitch", category: "Business", opener: "a business idea the learner would start if money weren't a problem" },
  { id: "negotiation", category: "Business", opener: "negotiating a salary or a deal, and what people get wrong" },
  { id: "long-distance", category: "Relationships", opener: "what keeps long-distance friendships and relationships alive" },
  { id: "family-expectations", category: "Relationships", opener: "family expectations and how they shape big life choices" },
  { id: "best-trip", category: "Storytelling", opener: "the most memorable trip the learner has taken, told as a story" },
  { id: "embarrassing-moment", category: "Storytelling", opener: "a funny or embarrassing misunderstanding, maybe a language mix-up" },
  { id: "humor-culture", category: "Humor", opener: "what makes something funny, and why humor is so hard across cultures" },
  { id: "tipping-debate", category: "Debate", opener: "a friendly debate: should tipping culture in the US be abolished?" },
  { id: "four-day-week", category: "Debate", opener: "a friendly debate: the four-day work week, great idea or overhyped?" },
  { id: "us-vs-home", category: "Cultural differences", opener: "surprising differences between American culture and the learner's home culture" },
  { id: "food-identity", category: "Culture", opener: "food, home cooking, and what dishes mean to people" },
  { id: "happiness-money", category: "Abstract", opener: "whether money can buy happiness, and what the learner thinks actually does" },
  { id: "free-will", category: "Abstract", opener: "how much of our lives we really choose, versus luck and circumstance" },
  { id: "learning-languages", category: "Personal experience", opener: "the learner's English journey: what worked, what was frustrating" },
  { id: "movies-shows", category: "Entertainment", opener: "a show or movie the learner couldn't stop thinking about" },
  { id: "sports-fitness", category: "Lifestyle", opener: "staying active, sports, and the excuses we all make" },
  { id: "city-life", category: "Lifestyle", opener: "big city versus small town living, and where the learner sees themself in ten years" },
  { id: "job-interview", category: "Role-play", opener: "a realistic role-play of a job interview for a role the learner would want" },
  { id: "neighbor-complaint", category: "Role-play", opener: "a role-play: politely dealing with a noisy neighbor" },
];

/** Pick a topic not used recently. Deterministic when `seed` is given (tests). */
export function pickTopic(recentTopicIds: string[], seed: number = Math.random()): Topic {
  const recent = new Set(recentTopicIds);
  const pool = TOPICS.filter((t) => !recent.has(t.id));
  const list = pool.length > 0 ? pool : TOPICS;
  return list[Math.floor(seed * list.length) % list.length];
}

export function topicById(id: string | null | undefined): Topic | undefined {
  return TOPICS.find((t) => t.id === id);
}
