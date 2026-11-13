export const expressions = [
  { keys: ['hehe', 'haha', 'lol', 'funny'], emoji: ['😂', '🤭', '😆', '🤣'], label: 'A little laugh' },
  { keys: ['love', 'heart', 'ily', 'miss'], emoji: ['❤️', '🥰', '💕', '🫶'], label: 'Send some love' },
  { keys: ['sad', 'cry', 'sorry'], emoji: ['🥺', '😢', '🫂', '💙'], label: 'Here for you' },
  { keys: ['wow', 'omg', 'amazing'], emoji: ['🤩', '😮', '✨', '🔥'], label: 'Big feelings' },
  { keys: ['hi', 'hey', 'hello', 'bye'], emoji: ['👋', '😊', '🌻', '💬'], label: 'Say hello' },
  { keys: ['thanks', 'thank', 'yay', 'congrats'], emoji: ['🙌', '🎉', '🙏', '🥳'], label: 'Celebrate it' },
];
export const emojiPalette = ['😊','😂','🤭','🥰','❤️','🫶','✨','🔥','👋','🎉','🥺','😎','👍','🙌','🌻','💙','☕','🌙','🤩','🫂','😆','💕','🙏','🥳'];
export function suggestExpressions(text: string) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return expressions.find(item => item.keys.some(key => words.slice(-4).includes(key)));
}
