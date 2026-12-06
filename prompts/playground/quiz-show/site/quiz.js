/* The show: one question at a time against a clock. The questions are in questions.js. */
const SECONDS = 15;
const $ = (id) => document.getElementById(id);
let index = 0, score = 0, streak = 0, correct = 0, fifty = true, locked = true, timer = 0, end = 0;

function show(id) {
  for (const section of ['intro', 'round', 'end']) $(section).hidden = section !== id;
}

function hud() {
  $('score').textContent = score;
  $('streak').hidden = streak < 3;
}

function ask() {
  const q = QUESTIONS[index];
  locked = false;
  end = Date.now() + SECONDS * 1000;
  $('category').textContent = q.category;
  $('count').textContent = `Question ${index + 1} of ${QUESTIONS.length}`;
  $('question').textContent = q.question;
  $('feedback').textContent = '';
  $('next').hidden = true;
  $('fifty').disabled = !fifty;
  $('options').replaceChildren(...q.options.map((text, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${'ABCD'[i]}. ${text}`;
    button.addEventListener('click', () => answer(i));
    return button;
  }));
  clearInterval(timer);
  timer = setInterval(tick, 100);
  tick();
}

function tick() {
  const left = Math.max(0, end - Date.now()) / 1000;
  $('clock').style.width = `${(left / SECONDS) * 100}%`;
  if (left === 0) answer(-1);
}

function answer(choice) {
  if (locked) return;
  locked = true;
  clearInterval(timer);
  const q = QUESTIONS[index];
  const left = Math.max(0, end - Date.now()) / 1000;
  const gained = choice === q.answer ? (100 + Math.round((50 * left) / SECONDS)) * (streak >= 3 ? 2 : 1) : 0;
  score += gained;
  streak = gained ? streak + 1 : 0;
  correct += gained ? 1 : 0;
  [...$('options').children].forEach((button, i) => {
    button.disabled = true;
    if (i === q.answer) button.classList.add('right');
    else if (i === choice) button.classList.add('wrong');
  });
  $('feedback').textContent = `${gained ? `Correct! +${gained}.` : choice < 0 ? 'Time is up.' : 'Not this one.'} Source: ${q.source}`;
  $('fifty').disabled = true;
  $('next').hidden = false;
  $('next').textContent = index + 1 < QUESTIONS.length ? 'Next question' : 'See my score';
  $('next').focus();
  hud();
}

function next() {
  index++;
  if (index < QUESTIONS.length) return ask();
  $('final').textContent = score;
  $('summary').textContent = `${correct} of ${QUESTIONS.length} right.`;
  show('end');
}

function start() {
  index = score = streak = correct = 0;
  fifty = true;
  hud();
  show('round');
  ask();
}

$('start').addEventListener('click', start);
$('again').addEventListener('click', start);
$('next').addEventListener('click', next);
$('fifty').addEventListener('click', () => {
  if (locked || !fifty) return;
  fifty = false;
  $('fifty').disabled = true;
  const wrong = [...$('options').children].filter((_, i) => i !== QUESTIONS[index].answer);
  for (const button of wrong.sort(() => Math.random() - 0.5).slice(0, 2)) button.disabled = true;
});
