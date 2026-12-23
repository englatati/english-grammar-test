import { questions } from './questions.js';
import { descriptions } from './results.js';
import { scoreAnswers } from './scoring.js';
import { analyticsEnabled, analyticsEndpoint } from './analytics-config.js';

const app = document.querySelector('#app');
let answers = Array(questions.length).fill(null);
let current = 0;
let shareAnonymous = false;
let attemptId = null;
let sent = false;
const note = 'Этот результат показывает только уровень грамматики. Он не оценивает разговорную речь, понимание английского на слух, произношение или активный словарный запас. Для точного определения общего уровня нужна дополнительная диагностика.';

function focusHeading() {
  app.querySelector('h1').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function welcome() {
  app.innerHTML = `<section class="welcome screen">
    <p class="eyebrow">Английский · первый шаг</p>
    <h1 tabindex="-1">Проверьте свою<br class="desktop-break"> грамматику английского</h1>
    <p class="lead">50 вопросов от базового уровня до B2. Тест поможет предварительно определить, насколько уверенно вы владеете английской грамматикой.</p>
    <div class="start-row"><button class="primary" id="start">Начать тест <span aria-hidden="true">→</span></button><span class="time">Примерное время: 10–15 минут</span></div>
    ${analyticsEnabled ? `<label class="analytics-consent"><input type="checkbox" id="share-anonymous"> Разрешаю сохранить мои ответы и результат в обезличенной статистике для улучшения программы обучения. Участие добровольное.</label>` : ''}
    <p class="disclaimer">Это не полноценное определение уровня английского: тест проверяет только грамматику. Разговорную речь, понимание на слух и активный словарный запас лучше проверить отдельно.</p>
  </section>`;
  document.querySelector('#start').addEventListener('click', () => {
    shareAnonymous = document.querySelector('#share-anonymous')?.checked === true;
    start();
  });
}

function start() {
  answers = Array(questions.length).fill(null);
  current = 0;
  attemptId = analyticsEnabled ? crypto.randomUUID() : null;
  sent = false;
  renderQuestion();
}

function renderQuestion() {
  const question = questions[current];
  app.innerHTML = `<section class="quiz screen">
    <div class="progress-label"><span>Вопрос ${current + 1} из ${questions.length}</span><span>${Math.round(current / questions.length * 100)}%</span></div>
    <progress max="${questions.length}" value="${current}" aria-label="Завершено вопросов">${current} из ${questions.length}</progress>
    <p class="eyebrow question-instruction">Выберите подходящий вариант</p>
    <h1 class="sentence" lang="en" tabindex="-1">${question.sentence.replace('___', '<span class="blank" aria-label="пропуск">___</span>')}</h1>
    <fieldset><legend class="sr-only">Варианты ответа</legend>${question.choices.map((choice, i) => `<label class="option"><input type="radio" name="answer" value="${i}" ${answers[current] === i ? 'checked' : ''}><span class="letter" aria-hidden="true">${'ABCD'[i]}</span><span lang="en">${choice}</span><span class="selected-mark" aria-hidden="true">✓</span></label>`).join('')}</fieldset>
    <div class="navigation"><button class="secondary" id="back" ${current === 0 ? 'disabled' : ''}><span aria-hidden="true">←</span> Назад</button><button class="primary" id="next" ${answers[current] === null ? 'disabled' : ''}>${current === questions.length - 1 ? 'Узнать результат' : 'Далее'} <span aria-hidden="true">→</span></button></div>
    <p class="quiz-hint">Можно вернуться назад и изменить ответ.</p>
  </section>`;
  app.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    answers[current] = Number(input.value);
    document.querySelector('#next').disabled = false;
  }));
  document.querySelector('#back').addEventListener('click', () => {
    if (current > 0) { current--; renderQuestion(); }
  });
  document.querySelector('#next').addEventListener('click', () => {
    if (answers[current] === null) return;
    if (current < questions.length - 1) { current++; renderQuestion(); }
    else renderResult();
  });
  focusHeading();
}

function renderResult() {
  const { scores, level } = scoreAnswers(questions, answers);
  const labels = ['База', 'A2 grammar', 'B1 grammar', 'B2 grammar'];
  const maxima = [10, 15, 15, 10];

  const mistakes = questions
    .map((question, index) => ({ question, index, selected: answers[index] }))
    .filter(({ question, selected }) => selected !== question.answer);

  const mistakesMarkup = mistakes.length
    ? `<section class="mistakes" aria-labelledby="mistakes-title">
        <div class="mistakes-title-row">
          <h2 id="mistakes-title">Ошибки в тесте</h2>
          <span>${mistakes.length}</span>
        </div>
        <div class="mistakes-list">
          ${mistakes.map(({ question, index, selected }) => `
            <article class="mistake-card">
              <p class="mistake-number">Вопрос ${index + 1}</p>
              <p class="mistake-sentence" lang="en">${question.sentence}</p>
              <div class="mistake-answers">
                <p><span>Ваш ответ</span><strong class="wrong-answer" lang="en">${question.choices[selected]}</strong></p>
                <p><span>Правильный ответ</span><strong class="correct-answer" lang="en">${question.choices[question.answer]}</strong></p>
              </div>
            </article>`).join('')}
        </div>
      </section>`
    : `<section class="mistakes mistakes-perfect" aria-labelledby="mistakes-title">
        <h2 id="mistakes-title">Ошибок нет</h2>
        <p>Все 50 ответов правильные.</p>
      </section>`;

  const teacherSummary = [
    `Ориентировочный уровень грамматики: ${level}`,
    '',
    `База: ${scores[0]} / 10`,
    `A2 grammar: ${scores[1]} / 15`,
    `B1 grammar: ${scores[2]} / 15`,
    `B2 grammar: ${scores[3]} / 10`,
    '',
    mistakes.length ? `Ошибки (${mistakes.length}):` : 'Ошибок нет.',
    ...mistakes.flatMap(({ question, index, selected }) => [
      `Вопрос ${index + 1}: ${question.sentence}`,
      `Ответ ученицы: ${question.choices[selected]}`,
      `Правильный ответ: ${question.choices[question.answer]}`,
      ''
    ])
  ].join('\n').trim();

  app.innerHTML = `<section class="result screen">
    <p class="eyebrow">Тест завершён · 50 из 50</p>
    <p class="result-intro">Ваш ориентировочный уровень грамматики — ${level}</p>
    <h1 tabindex="-1" class="${level === 'A1 пока не сформирован' ? 'base-heading' : 'level'}">${level === 'A1 пока не сформирован' ? 'Базовая грамматика пока требует внимания' : level}</h1>
    <p class="lead result-description">${descriptions[level]}</p>
    <div class="scores">${scores.map((score, i) => `<div class="score-row"><span>${labels[i]}</span><span class="score-track" aria-hidden="true"><span style="width:${score / maxima[i] * 100}%"></span></span><strong>${score} / ${maxima[i]}</strong></div>`).join('')}</div>
    <p class="disclaimer">${note}</p>
    ${mistakesMarkup}
    ${analyticsEnabled ? `<section class="analytics-survey">
      <h2>Помогите улучшить программу</h2>
      <p>По желанию ответьте на один вопрос. Результат теста уже доступен. Имя, email и телефон не запрашиваются.</p>
      <label for="interest">Вам интересны групповые занятия английским?</label>
      <select id="interest"><option value="">Не отвечать</option><option value="yes">Да</option><option value="maybe">Возможно</option><option value="no">Нет</option></select>
      <button class="secondary" id="send-anonymous">Поделиться ответами анонимно</button>
      <p id="analytics-status" role="status" aria-live="polite"></p>
    </section>` : ''}
    <div class="result-actions">
      <button class="secondary copy-result" id="copy-result">Скопировать результат для преподавателя</button>
      <span class="copy-status" id="copy-status" role="status" aria-live="polite"></span>
      <button class="primary" id="restart">Пройти тест ещё раз <span aria-hidden="true">↗</span></button>
    </div>
  </section>`;

  document.querySelector('#copy-result').addEventListener('click', async () => {
    const status = document.querySelector('#copy-status');
    try {
      await navigator.clipboard.writeText(teacherSummary);
      status.textContent = 'Результат скопирован';
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = teacherSummary;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      status.textContent = 'Результат скопирован';
    }
  });

  document.querySelector('#restart').addEventListener('click', () => {
    if (!analyticsEnabled) return start();
    shareAnonymous = false;
    welcome();
    focusHeading();
  });
  if (analyticsEnabled) {
    const button = document.querySelector('#send-anonymous');
    const status = document.querySelector('#analytics-status');
    const interest = document.querySelector('#interest');
    const payload = { id: attemptId, answers: [...answers] };
    let busy = false;
    async function send(includeInterest = false) {
      if (busy) return;
      busy = true;
      button.disabled = true;
      status.textContent = 'Сохраняем…';
      try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(questions)));
        const version = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0,16);
        const response = await fetch(analyticsEndpoint, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({...payload, version, interest: includeInterest ? interest.value || null : null}),
          credentials: 'omit'
        });
        if (!response.ok) throw new Error('save failed');
        sent = true;
        status.textContent = 'Спасибо! Анонимный результат сохранён.';
        button.textContent = 'Сохранить ответ на опрос';
      } catch {
        status.textContent = 'Не удалось сохранить статистику. Ваш результат теста доступен. Попробуйте ещё раз, если хотите.';
      } finally {
        busy = false;
        button.disabled = false;
      }
    }
    button.addEventListener('click', () => send(true));
    if (shareAnonymous && !sent) void send();
  }
  focusHeading();
}

welcome();

