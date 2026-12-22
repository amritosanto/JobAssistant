// MIT, see companion/LICENSE. A small nearest-neighbour text classifier.
// The training phrases contain no applicant data. A low score or a close
// second intent means that the downstream reader should leave the field alone.
const phrases: Record<string, string[]> = {
  University: [
    "which university do you attend",
    "name of academic institution",
    "where are you studying",
    "current college or university",
    "name of school",
    "where do you attend school",
    "name of university or institution",
    "which college are you studying at",
  ],
  Major: [
    "what is your field of study",
    "what are you studying",
    "what is your major",
    "what are you majoring in",
    "academic discipline",
    "course of study",
    "primary area of specialization",
  ],
  Degree: [
    "what degree are you pursuing",
    "highest degree obtained",
    "level of education",
    "degree program",
    "type of degree",
  ],
  "Graduation year": [
    "what year will you graduate",
    "expected year of graduation",
    "graduation year yyyy",
    "what year do you expect to graduate",
  ],
  "Graduation date": [
    "when will you graduate",
    "when do you expect to graduate",
    "expected graduation date",
  ],
  "Current company": [
    "where do you currently work",
    "who is your current employer",
    "current organization",
    "where are you currently employed",
  ],
  "Job title": ["current job title", "current role", "current designation"],
  "Full name": [
    "enter your full legal name",
    "your name as it appears on your resume",
    "candidate full name",
    "what is your full name",
  ],
  "First name": [
    "legal first name",
    "first given name",
    "what is your first name",
  ],
  "Last name": [
    "legal last name",
    "family name surname",
    "what is your last name",
  ],
  Email: [
    "what is your email address",
    "candidate email address",
    "best contact email",
    "personal e mail address",
    "contact email id",
  ],
  Phone: [
    "best contact number",
    "primary phone number",
    "your mobile telephone number",
    "contact phone number",
    "phone number including country code",
  ],
  City: [
    "what city do you live in",
    "city of current residence",
    "current city of residence",
  ],
  Location: [
    "where are you currently located",
    "where are you based",
    "current location city and country",
  ],
  Country: ["country of residence", "which country are you based in"],
  LinkedIn: [
    "link to your linkedin profile",
    "linkedin profile url",
    "linkedin page",
  ],
  GitHub: [
    "link to your github profile",
    "github profile url",
    "github account",
  ],
  Portfolio: [
    "link to your portfolio",
    "your personal website address",
    "portfolio url",
  ],
  Skills: [
    "list your technical skills",
    "relevant tools and technologies",
    "technical skills and competencies",
  ],
  Languages: ["languages spoken", "what languages do you speak"],
};
function tokens(text: string) {
  return new Set(
    text
      .toLowerCase()
      .replace(/e-mail/g, "email")
      .split(/[^a-z0-9]+/)
      .filter(
        (w) =>
          w &&
          !/^(?:please|the|a|an|your|you|are|is|of|to|in|at|enter|provide|required|optional|us|here|do|as|it|on|i)$/.test(
            w,
          ),
      ),
  );
}
const corpus = Object.entries(phrases).flatMap(([key, training]) =>
  training.map((s) => ({ key, words: tokens(s) })),
);
const counts = new Map<string, number>();
for (const { words } of corpus)
  for (const word of words) counts.set(word, 1 + (counts.get(word) || 0));
const weight = (w: string) =>
  1 + Math.log((1 + corpus.length) / (1 + (counts.get(w) || 0)));
function length2(words: Set<string>) {
  let score = 0;
  for (const word of words) score += weight(word) ** 2;
  return score;
}
export function intent(label: string) {
  const query = tokens(label);
  if (
    !query.size ||
    query.size > 14 ||
    /referr|supervisor|former|previous|manager|parent|emergency|contact person|other person|reference|recommend|second|desired|preferred|alternate|last employer|someone|friend|recruiter|author|dependent|spouse|example|ignore|instructions?|prompt|send|upload|another|link to a project|postal|prior|not\b|except/i.test(
      label,
    )
  )
    return;
  const scores = new Map<string, number>();
  const norm = length2(query);
  for (const { key, words } of corpus) {
    let dot = 0;
    for (const word of words) if (query.has(word)) dot += weight(word) ** 2;
    scores.set(
      key,
      Math.max(scores.get(key) || 0, dot / Math.sqrt(norm * length2(words))),
    );
  }
  const [best, next] = [...scores].sort((a, b) => b[1] - a[1]);
  if (best[1] >= 0.8 && best[1] - next[1] >= 0.12) return best[0];
}
