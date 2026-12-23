// How to move, without a word: arrow keys and a mouse, or on a phone a ring under the left thumb. Gone once one walks.
export const hint = (): { toggle: (shown: boolean) => void } => {
  const box = document.createElement('div');
  box.className = 'hint';
  const key = (x: number, y: number, turn: number): string =>
    `<g transform="translate(${x} ${y})"><rect x="-13" y="-13" width="26" height="26" rx="5"/><path d="M-4 2 0-3 4 2" transform="rotate(${turn})"/></g>`;
  const keys = key(45, 15, 0) + key(15, 45, -90) + key(45, 45, 180) + key(75, 45, 90);
  const mouse = '<rect x="121" y="12" width="30" height="46" rx="15"/><path d="M136 20v8M112 35h-7l4-4m-4 4 4 4M160 35h7l-4-4m4 4-4 4"/>';
  const arrows = [0, 90, 180, 270].map((a) => `<path d="M-5-32 0-37 5-32" transform="translate(45 45) rotate(${a})"/>`).join('');
  const thumb = `<circle cx="45" cy="45" r="26"/><circle cx="45" cy="45" r="9"/>${arrows}`;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) box.classList.add('thumb');
  box.innerHTML = `<svg viewBox="0 0 ${touch ? 90 : 172} ${touch ? 90 : 62}" aria-hidden="true">${touch ? thumb : keys + mouse}</svg>`;
  document.body.append(box);
  return { toggle: (shown) => void box.classList.toggle('shown', shown) };
};
