export const reactions = {
  focus: 'Locked in', yay: 'Let’s go!', sleep: 'Sleepy', thanks: 'Thank you',
  break: 'Break time', wow: 'Wow!', done: 'Done!', help: 'Send help', gg: 'Nice one',
};

export function chatGif(text: string) {
  const match = /^\[gif:([a-z]+)\](?:\s|$)/.exec(text);
  if (match && Object.prototype.hasOwnProperty.call(reactions, match[1])) {
    const id = match[1] as keyof typeof reactions;
    return { src: `/chat/${id}.gif`, alt: reactions[id], caption: text.slice(match[0].length), external: false };
  }
  // Only direct GIFs on known media hosts. Never embed arbitrary chat URLs.
  if (!/^https:\/\/media\d*\.(?:giphy|tenor)\.com\/[^\s?#]+\.gif(?:\?\S*)?$/i.test(text)) return null;
  return { src: text, alt: 'Shared GIF', caption: '', external: true };
}

// Keep the attachment in the existing room message while editing only its caption.
export function gifInput(draft: string, change: (draft: string) => void) {
  const gif = chatGif(draft);
  const value = gif && !gif.external ? gif.caption : draft;
  const prefix = gif && !gif.external ? draft.slice(0, draft.indexOf(']') + 1) + ' ' : '';
  return {
    value,
    maxLength: 300 - prefix.length,
    onChange: (event: { target: { value: string } }) => change(prefix + event.target.value),
  };
}
