/**
 * Pause and speed buttons for the offline simulation, next to the clock, and
 * the button that starts the square over. A world server keeps its own time,
 * so these only appear when the simulation runs in this browser.
 */
const SPEEDS = [
  { n: 0, icon: '❚❚', label: 'Pause' },
  { n: 1, icon: '▶', label: 'Normal speed' },
  { n: 2, icon: '▶▶', label: 'Double speed' },
  { n: 4, icon: '▶▶▶', label: 'Four times the speed' },
];

/**
 * @param {HTMLElement} host
 * @param {{resumed: boolean, setSpeed(n: number): void, startOver(): void}} time  from net.js
 * @param {(n: number) => void} onSpeed  tells the renderer how fast bodies should move
 */
export function addTimeControls(host, time, onSpeed) {
  const el = document.createElement('div');
  el.className = 'time';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Speed of time');
  const buttons = SPEEDS.map(({ n, icon, label }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = icon;
    b.title = n === 0 ? `${label} (Space)` : label;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => set(n));
    el.append(b);
    return b;
  });
  const over = document.createElement('button');
  over.type = 'button';
  over.className = 'over';
  over.textContent = 'Start over';
  over.title = 'Forget everyone’s moods, skills, friendships and simulated balances';
  over.hidden = !time.resumed;
  over.addEventListener('click', () => {
    // A second press within a few seconds confirms.
    if (over.dataset.sure) return time.startOver();
    over.dataset.sure = '1';
    over.textContent = 'Sure? Press again';
    setTimeout(() => {
      delete over.dataset.sure;
      over.textContent = 'Start over';
    }, 4000);
  });
  el.append(over);
  host.append(el);

  let speed = 1;
  let before = 1;
  function set(n) {
    if (n === 0 && speed !== 0) before = speed;
    speed = n;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i].n === n)));
    document.body.classList.toggle('paused', n === 0);
    time.setSpeed(n);
    onSpeed(n);
  }
  addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    // Space belongs to whatever has focus: typing, or pressing a button.
    if (document.activeElement && document.activeElement !== document.body) return;
    e.preventDefault();
    set(speed === 0 ? before || 1 : 0);
  });
  set(1);
}
