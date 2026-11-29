/**
 * Original shadowing sentences (written for this app) grouped by General American pronunciation feature.
 * `focus` lists the words where the feature happens, highlighted in the UI and used for targeted feedback.
 */

export const FEATURES = [
  { id: "american_r", label: "American R", tip: "Curl the tongue back without touching the roof of the mouth; the R is always pronounced, even after vowels (car, word, better)." },
  { id: "flap_t", label: "Flap T", tip: "A T between vowels becomes a quick tap like a soft D: water → \"wader\", better → \"bedder\", get it → \"geddit\"." },
  { id: "th", label: "TH", tip: "Put the tongue tip lightly between your teeth. Voiced in the, this, though; voiceless in think, three, both." },
  { id: "vowels", label: "Vowels", tip: "Contrast short and long vowels: ship/sheep, full/fool, cat/cut. The American æ in \"cat\" is wide and open." },
  { id: "word_stress", label: "Word stress", tip: "Stressed syllables are longer, louder and higher; unstressed ones shrink to a quick \"uh\" (schwa)." },
  { id: "sentence_stress", label: "Sentence stress", tip: "Stress the content words (nouns, main verbs, adjectives); glide over the function words." },
  { id: "intonation", label: "Intonation", tip: "Falling at the end of statements and wh-questions; rising on yes/no questions and when you're unsure." },
  { id: "rhythm", label: "Rhythm", tip: "English is stress-timed: beats fall on stressed syllables, and the small words squeeze in between." },
  { id: "linking", label: "Linking", tip: "Connect a final consonant to the next vowel: turn it off → \"tur-ni-toff\", pick it up → \"pi-ki-tup\"." },
  { id: "reductions", label: "Reductions", tip: "Casual speech shortens common words: going to → gonna, want to → wanna, did you → \"didja\", and → \"n\"." },
] as const;

export type FeatureId = (typeof FEATURES)[number]["id"];

export type ShadowSentence = { id: string; feature: FeatureId; text: string; focus: string[] };

const S = (feature: FeatureId, items: [string, string[]][]): ShadowSentence[] =>
  items.map(([text, focus], i) => ({ id: `${feature}-${i + 1}`, feature, text, focus }));

export const SENTENCES: ShadowSentence[] = [
  ...S("american_r", [
    ["Our car broke down right before the long weekend.", ["our", "car", "right", "before", "weekend"]],
    ["I'd rather work from home on Thursdays.", ["rather", "work", "Thursdays"]],
    ["Her sister really prefers the earlier train.", ["her", "sister", "really", "prefers", "earlier", "train"]],
    ["The restaurant around the corner is never crowded.", ["restaurant", "around", "corner", "never", "crowded"]],
  ]),
  ...S("flap_t", [
    ["Could you get a bottle of water for me?", ["get a", "bottle", "water"]],
    ["It's a little better than it was at first.", ["little", "better", "it was", "at first"]],
    ["What a beautiful city, I can't wait to see it.", ["what a", "beautiful", "city", "see it"]],
    ["Put it on the table and let it sit for a minute.", ["put it", "let it", "sit for"]],
  ]),
  ...S("th", [
    ["I think those three things are worth the money.", ["think", "those", "three", "things", "worth", "the"]],
    ["They thought the weather would be better this month.", ["they", "thought", "the", "weather", "this", "month"]],
    ["Both of them were there on Thursday.", ["both", "them", "there", "Thursday"]],
    ["Thanks for the birthday gift, that was thoughtful.", ["thanks", "the", "birthday", "that", "thoughtful"]],
  ]),
  ...S("vowels", [
    ["Did you sleep well, or did you just sit and read?", ["sleep", "sit", "read"]],
    ["The full moon looked like a pool of light.", ["full", "moon", "pool"]],
    ["My cat sat on the cap and the cup fell off.", ["cat", "sat", "cap", "cup"]],
    ["He'll leave the ship before the sheep arrive.", ["leave", "ship", "sheep"]],
  ]),
  ...S("word_stress", [
    ["We need to develop a better photography portfolio.", ["develop", "photography", "portfolio"]],
    ["The economy affects everyone's economic decisions.", ["economy", "economic", "decisions"]],
    ["I'll record a quick video of the record player.", ["record", "video", "record"]],
    ["Her presentation was comfortable and interesting.", ["presentation", "comfortable", "interesting"]],
  ]),
  ...S("sentence_stress", [
    ["I didn't say she stole the money.", ["didn't", "say", "stole", "money"]],
    ["We should probably leave before the traffic gets bad.", ["probably", "leave", "traffic", "bad"]],
    ["Can you send me the file when you get a chance?", ["send", "file", "chance"]],
    ["I was going to call you, but my phone died.", ["call", "phone", "died"]],
  ]),
  ...S("intonation", [
    ["Are you coming to the party tonight?", ["coming", "tonight"]],
    ["Where did you put the keys?", ["where", "keys"]],
    ["I'm not sure, maybe next week?", ["sure", "next week"]],
    ["That's great news, congratulations!", ["great", "congratulations"]],
  ]),
  ...S("rhythm", [
    ["I'd like a cup of coffee and a piece of cake.", ["like", "cup", "coffee", "piece", "cake"]],
    ["She wants to go to the beach on the weekend.", ["wants", "go", "beach", "weekend"]],
    ["It's the best idea I've heard in a long time.", ["best", "idea", "heard", "long", "time"]],
    ["Give it to him when he gets back from work.", ["give", "gets", "back", "work"]],
  ]),
  ...S("linking", [
    ["Turn it off and pick it up later.", ["turn it off", "pick it up"]],
    ["Can I have an apple and an orange?", ["can I", "have an", "an apple", "an orange"]],
    ["Hold on, I'll check it out in a minute.", ["hold on", "check it out", "in a"]],
    ["Come on in and make yourself at home.", ["come on in", "yourself at"]],
  ]),
  ...S("reductions", [
    ["I'm gonna grab something to eat, do you wanna come?", ["gonna", "wanna"]],
    ["What do you want to do this weekend?", ["what do you", "want to"]],
    ["Did you get a chance to look at it?", ["did you", "get a", "look at it"]],
    ["I've got to go, but let me know how it goes.", ["got to", "let me"]],
  ]),
];

export function sentencesFor(feature: FeatureId) {
  return SENTENCES.filter((s) => s.feature === feature);
}

export function sentenceById(id: string) {
  return SENTENCES.find((s) => s.id === id);
}
