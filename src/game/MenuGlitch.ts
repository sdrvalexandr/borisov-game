const effects = ['serif', 'ink', 'type', 'wrap', 'wrap-late'] as const;
type Effect = typeof effects[number];

function markWord(label: HTMLElement, effect: Effect): void {
  const text = label.textContent;
  const words = Array.from(text.matchAll(/\p{L}{5,}/gu));
  const word = words[Math.floor(Math.random() * words.length)];
  if (!word) return;

  const cut = 1 + Math.floor(Math.random() * (word[0].length - 3));
  const start = word.index + cut;
  const wrap = effect.startsWith('wrap');
  const end = wrap ? word.index + word[0].length : start + 2;
  const fragment = document.createElement('span');
  fragment.className = 'glitch-' + effect;
  fragment.textContent = text.slice(start, end);
  label.replaceChildren(text.slice(0, start));
  if (wrap) label.append(document.createElement('br'));
  label.append(fragment, text.slice(end));
}

export function startMenuGlitch(menu: HTMLElement): () => void {
  const labels = Array.from(menu.querySelectorAll<HTMLElement>('.role-name'))
    .filter(label => /\p{L}{5,}/u.test(label.textContent));
  const touched: HTMLElement[] = [];
  const timers: number[] = [];
  function mark(label: HTMLElement, effect: Effect) {
    markWord(label, effect);
    touched.push(label);
  }

  const counts = [1, 2, 2, 1, 2];
  effects.forEach((effect, index) => {
    const delay = index === 0 ? 10 : 9 + index * 3 + Math.random() * 2;
    timers.push(window.setTimeout(() => {
      if (effect === 'serif') mark(menu.querySelector('.section-title')!, effect);
      if (effect === 'ink') mark(menu.querySelector('.eyebrow')!, effect);
      for (let n = 0; n < counts[index] && labels.length; n++) {
        const [label] = labels.splice(Math.floor(Math.random() * labels.length), 1);
        mark(label, effect);
      }
    }, delay * 1000));
  });
  timers.push(window.setTimeout(() => menu.classList.add('glitch-grid'), 24000));
  timers.push(window.setTimeout(() => menu.classList.add('glitch-signoff'), 28000));
  return () => {
    timers.forEach(clearTimeout);
    menu.classList.remove('glitch-grid', 'glitch-signoff');
    touched.forEach(label => label.replaceChildren(label.textContent));
  };
}
