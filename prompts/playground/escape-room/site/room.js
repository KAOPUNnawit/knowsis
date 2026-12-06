/* The room: one object for each puzzle, and a door that opens when every puzzle is solved. The puzzles are in puzzles.js. */
const $ = (id) => document.getElementById(id);
const solved = new Set();
let current = 0, startedAt = 0;
const same = (a, b) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

function show(id) {
  for (const section of ['intro', 'play', 'out']) $(section).hidden = section !== id;
}

function thing(label, hue, click) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'thing';
  button.style.setProperty('--hue', hue);
  button.textContent = label;
  button.addEventListener('click', click);
  return button;
}

function drawWall() {
  $('keys').textContent = solved.size;
  $('wall').replaceChildren(
    ...PUZZLES.map((p, i) => {
      const button = thing(solved.has(i) ? `${p.object} (solved)` : p.object, 40 + i * 65, () => search(i));
      button.disabled = solved.has(i);
      return button;
    }),
    Object.assign(thing('Door', 28, openDoor), { id: 'door' }),
  );
}

function search(i) {
  current = i;
  $('where').textContent = PUZZLES[i].object;
  $('clue').textContent = PUZZLES[i].clue;
  $('ask').textContent = PUZZLES[i].question;
  $('says').textContent = '';
  $('answer').value = '';
  $('puzzle').hidden = false;
  $('answer').focus();
}

function openDoor() {
  $('puzzle').hidden = true;
  if (solved.size < PUZZLES.length) {
    $('note').textContent = `The door is locked. You have ${solved.size} of ${PUZZLES.length} keys.`;
    return;
  }
  const seconds = Math.round((Date.now() - startedAt) / 1000);
  $('time').textContent = `You got out in ${Math.floor(seconds / 60)} min ${seconds % 60} s.`;
  show('out');
}

function start() {
  solved.clear();
  startedAt = Date.now();
  $('total').textContent = PUZZLES.length;
  $('note').textContent = '';
  $('puzzle').hidden = true;
  drawWall();
  show('play');
}

$('start').addEventListener('click', start);
$('again').addEventListener('click', start);
$('back').addEventListener('click', () => ($('puzzle').hidden = true));
$('hint').addEventListener('click', () => ($('says').textContent = `Hint: ${PUZZLES[current].hint}`));
// The preview's sandbox does not allow form submission, so this is a button and the Enter key, not a form.
function tryAnswer() {
  if (!same($('answer').value, PUZZLES[current].answer)) {
    $('says').textContent = 'That is not it. Try again, or ask for the hint.';
    return;
  }
  solved.add(current);
  $('puzzle').hidden = true;
  $('note').textContent = `You found a key. Source: ${PUZZLES[current].source}.${solved.size === PUZZLES.length ? ' The door is ready to open.' : ''}`;
  drawWall();
  $('door').focus();
}
$('try').addEventListener('click', tryAnswer);
$('answer').addEventListener('keydown', (event) => event.key === 'Enter' && tryAnswer());
