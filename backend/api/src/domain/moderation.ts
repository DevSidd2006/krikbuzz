export interface ModerationOutcome {
  allowed: boolean;
  reason: string | null;
}

const BLOCKED_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|dickhead|motherfucker|cunt|slut|whore)\b/i,
  /\b(kill yourself|kys|go die|i will kill you)\b/i,
  /\b(retard|retarded|faggot|nigger|chink|spic|kike)\b/i,
  /<\s*script\b/i
];

export function screenChatBaseline(text: string): ModerationOutcome {
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        reason: "Message violates community guidelines and cannot be posted."
      };
    }
  }
  return { allowed: true, reason: null };
}
