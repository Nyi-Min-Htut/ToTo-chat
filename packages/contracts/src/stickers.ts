export const stickerIds = ['hehe', 'love', 'wow', 'hello', 'hug', 'party', 'sleepy', 'yes', 'oops', 'cool', 'thanks', 'bye'] as const;
export type StickerId = typeof stickerIds[number];
export const stickerCatalog: { id: StickerId; label: string; color: string; words: string[]; category: 'moods' | 'love' | 'daily' }[] = [
  { id: 'hehe', label: 'Hehe!', color: '#ffc654', words: ['hehe', 'haha', 'lol', 'lmao', 'funny', '😂', '🤣'], category: 'moods' },
  { id: 'love', label: 'Love you', color: '#ff8fb4', words: ['love', 'ily', 'miss you', 'heart', '❤️', '🥰'], category: 'love' },
  { id: 'wow', label: 'OMG!', color: '#bda4ff', words: ['wow', 'omg', 'amazing', '🤩', '😮'], category: 'moods' },
  { id: 'hello', label: 'Hey you', color: '#96d8b5', words: ['hi', 'hey', 'hello', 'မင်္ဂလာပါ', '👋'], category: 'daily' },
  { id: 'hug', label: 'Big hug', color: '#ffb8a5', words: ['sad', 'sorry', 'hug', 'cry', '🥺', '🫂'], category: 'love' },
  { id: 'party', label: 'Let’s go!', color: '#a6d7ff', words: ['yay', 'congrats', 'party', 'celebrate', '🎉', '🥳'], category: 'moods' },
  { id: 'sleepy', label: 'Zzz…', color: '#b7b9ed', words: ['sleep', 'sleepy', 'night', 'tired', '😴'], category: 'daily' },
  { id: 'yes', label: 'You got it', color: '#b5df91', words: ['yes', 'okay', 'ok', 'sure', '👍'], category: 'daily' },
  { id: 'oops', label: 'Oops!', color: '#ffb789', words: ['oops', 'awkward', 'uh oh', '😅'], category: 'moods' },
  { id: 'cool', label: 'So cool', color: '#88d9d8', words: ['cool', 'nice', 'slay', '🔥', '😎'], category: 'moods' },
  { id: 'thanks', label: 'Thank you', color: '#f4b9db', words: ['thanks', 'thank you', 'thank', '🙏', 'ကျေးဇူး'], category: 'love' },
  { id: 'bye', label: 'See ya', color: '#c3d594', words: ['bye', 'later', 'see you'], category: 'daily' },
];
export function getSticker(id: string) { return stickerCatalog.find(sticker => sticker.id === id); }
export function suggestStickers(text: string) {
  const recent = text.toLowerCase().trim().slice(-100);
  const words = recent.match(/[\p{L}\p{N}]+/gu)?.slice(-5) ?? [];
  return stickerCatalog.filter(sticker => sticker.words.some(word =>
    /[a-z]/i.test(word) ? (word.includes(' ') ? words.join(' ').includes(word) : words.includes(word)) : recent.includes(word),
  )).slice(0, 4);
}
export const reactionEmoji = ['❤️', '😂', '🔥', '🥰', '😮', '👍'] as const;
