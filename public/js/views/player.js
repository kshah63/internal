import { api } from '../api.js';
import { esc, toast, DIFF_POINTS, DIFF_LABEL } from '../util.js';

let activeDrill = null;

export function hasActiveDrill() {
  return Boolean(activeDrill);
}

export function startDrill(questions, opts = {}) {
  activeDrill = {
    questions,
    timerSeconds: opts.timerSeconds || 0,
    label: opts.label || 'Drill',
  };
  if (location.hash === '#/play') {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = '#/play';
  }
}

export function renderPlayer(view) {
  if (!activeDrill) {
    location.hash = '#/home';
    return;
  }

  const drill = activeDrill;
  const questions = drill.questions;
  let index = 0;
  const revealed = questions.map(() => false);
  const marks = questions.map(() => new Map()); // studentId -> 'right' | 'wrong'
  const picks = new Map(); // studentId -> times picked
  let roster = { students: [] };
  let timerHandle = null;
  let timeLeft = 0;
  let audioCtx = null;
  let sessionSaved = false;
  let onEndScreen = false;
  let pickerCycle = null;

  // ------------------------------------------------------------- helpers
  function beep() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.frequency.value = 640;
      gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.6);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.6);
    } catch {}
  }

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function startTimer() {
    stopTimer();
    if (!drill.timerSeconds || revealed[index]) return;
    timeLeft = drill.timerSeconds;
    updateTimerRing();
    timerHandle = setInterval(() => {
      timeLeft -= 0.1;
      if (timeLeft <= 0) {
        timeLeft = 0;
        stopTimer();
        beep();
      }
      updateTimerRing();
    }, 100);
  }

  function updateTimerRing() {
    const ring = view.querySelector('.timer-ring');
    if (!ring) return;
    const pct = drill.timerSeconds ? (timeLeft / drill.timerSeconds) * 100 : 100;
    ring.style.setProperty('--pct', `${pct}%`);
    ring.querySelector('span').textContent = Math.ceil(timeLeft);
    ring.classList.toggle('done', timeLeft <= 0);
  }

  function totals() {
    const map = new Map();
    for (const s of roster.students) {
      map.set(s.id, { id: s.id, name: s.name, correct: 0, wrong: 0, points: 0 });
    }
    marks.forEach((m, qi) => {
      const pts = DIFF_POINTS[questions[qi].difficulty] || 1;
      for (const [sid, val] of m) {
        const t = map.get(sid);
        if (!t) continue;
        if (val === 'right') {
          t.correct += 1;
          t.points += pts;
        } else {
          t.wrong += 1;
        }
      }
    });
    return map;
  }

  function leaderboard() {
    return [...totals().values()].sort(
      (a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name)
    );
  }

  // ------------------------------------------------------------ rendering
  function optionHtml(q, isRevealed) {
    if (q.type === 'short') {
      return `<div class="short-answer ${isRevealed ? 'revealed' : ''}">${
        isRevealed ? esc(q.answer) : 'Answer hidden — press Reveal'
      }</div>`;
    }
    return `<div class="player-options">${q.options
      .map((opt, i) => {
        const cls = isRevealed ? (i === q.answerIndex ? 'correct' : 'dim') : '';
        return `<div class="player-opt ${cls}"><span class="letter">${String.fromCharCode(65 + i)}</span><span>${esc(opt)}</span></div>`;
      })
      .join('')}</div>`;
  }

  function scoringHtml(q) {
    if (!roster.students.length) {
      return `<div class="score-panel muted">No students in the roster yet — add them under <b>Class</b> to track scores.</div>`;
    }
    const m = marks[index];
    return `<div class="score-panel">
      <div class="row spread" style="margin-bottom:0.6rem">
        <span class="muted small">Who got it? (worth ${DIFF_POINTS[q.difficulty] || 1} pt${(DIFF_POINTS[q.difficulty] || 1) === 1 ? '' : 's'})</span>
      </div>
      <div class="score-chips">
        ${roster.students
          .map((s) => {
            const mark = m.get(s.id);
            const cls = mark === 'right' ? 'marked-right' : mark === 'wrong' ? 'marked-wrong' : '';
            return `<span class="score-chip ${cls}" data-sid="${esc(s.id)}">
              ${esc(s.name)}
              <button class="mark-right" title="Correct" data-mark="right">✓</button>
              <button class="mark-wrong" title="Incorrect" data-mark="wrong">✗</button>
            </span>`;
          })
          .join('')}
      </div>
    </div>`;
  }

  function scoreboardHtml() {
    if (!roster.students.length) return '';
    const rows = leaderboard().filter((t) => t.correct || t.wrong);
    if (!rows.length) return '';
    return `<div class="scoreboard-strip">${rows
      .map((t) => `<span><b>${esc(t.name)}</b> ${t.points} pt${t.points === 1 ? '' : 's'}</span>`)
      .join('')}</div>`;
  }

  function closePicker() {
    if (pickerCycle) {
      clearInterval(pickerCycle);
      pickerCycle = null;
    }
    document.querySelectorAll('.picker-overlay').forEach((n) => n.remove());
  }

  function renderQuestion() {
    stopTimer();
    onEndScreen = false;
    const q = questions[index];
    const isRevealed = revealed[index];
    const diff = q.difficulty || 'medium';

    view.innerHTML = `
      <div class="player">
        <div class="player-top">
          <div class="player-progress">${index + 1} / ${questions.length}</div>
          <div class="player-tags">
            <span class="badge badge-type">${esc(q.subject)} · ${esc(q.topic)}</span>
            <span class="badge badge-${diff}">${DIFF_LABEL[diff] || diff}</span>
          </div>
          ${
            drill.timerSeconds && !isRevealed
              ? `<div class="timer-wrap"><div class="timer-ring"><span></span></div></div>`
              : ''
          }
          <button class="btn btn-ghost" id="fullscreen-btn" title="Fullscreen (F)">⛶</button>
          <button class="btn btn-danger" id="end-btn">End</button>
        </div>

        <div class="player-question">
          <div class="player-qtext">${esc(q.question)}</div>
          ${optionHtml(q, isRevealed)}
          ${isRevealed && q.explanation ? `<div class="explanation">${esc(q.explanation)}</div>` : ''}
          ${isRevealed ? scoringHtml(q) : ''}
        </div>

        ${scoreboardHtml()}

        <div class="player-controls">
          <button class="btn" id="prev-btn" ${index === 0 ? 'disabled' : ''}>◀ Prev</button>
          <button class="btn btn-primary btn-big" id="reveal-btn" ${isRevealed ? 'disabled' : ''}>
            ${isRevealed ? 'Revealed' : 'Reveal answer'}
          </button>
          <button class="btn" id="pick-btn" ${roster.students.length ? '' : 'disabled'}>🎲 Pick student</button>
          <button class="btn" id="next-btn">${index === questions.length - 1 ? 'Finish ✓' : 'Next ▶'}</button>
        </div>
      </div>
    `;

    view.querySelector('#prev-btn').addEventListener('click', prev);
    view.querySelector('#next-btn').addEventListener('click', next);
    view.querySelector('#reveal-btn').addEventListener('click', reveal);
    view.querySelector('#pick-btn').addEventListener('click', pickStudent);
    view.querySelector('#end-btn').addEventListener('click', () => renderEnd(false));
    view.querySelector('#fullscreen-btn').addEventListener('click', toggleFullscreen);

    view.querySelectorAll('.score-chip button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.closest('.score-chip').dataset.sid;
        const markValue = btn.dataset.mark;
        const m = marks[index];
        if (m.get(sid) === markValue) m.delete(sid);
        else m.set(sid, markValue);
        sessionSaved = false; // scores changed since the last save
        renderQuestion();
      });
    });

    if (!isRevealed) startTimer();
  }

  function reveal() {
    if (revealed[index]) return;
    revealed[index] = true;
    stopTimer();
    renderQuestion();
  }

  function next() {
    if (index >= questions.length - 1) {
      renderEnd(true);
      return;
    }
    index += 1;
    renderQuestion();
  }

  function prev() {
    if (index === 0) return;
    index -= 1;
    renderQuestion();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  }

  // ------------------------------------------------------- student picker
  function pickStudent() {
    closePicker(); // repeated presses must not stack overlays/intervals
    const students = roster.students;
    if (!students.length) return;

    // Prefer students with the fewest picks + scored attempts so everyone
    // gets a turn.
    const tally = totals();
    const load = (s) => {
      const t = tally.get(s.id) || { correct: 0, wrong: 0 };
      return (picks.get(s.id) || 0) + t.correct + t.wrong;
    };
    const minLoad = Math.min(...students.map(load));
    const pool = students.filter((s) => load(s) === minLoad);
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    picks.set(chosen.id, (picks.get(chosen.id) || 0) + 1);

    const overlay = document.createElement('div');
    overlay.className = 'picker-overlay';
    overlay.innerHTML = `<div class="picker-name"></div><div class="muted">tap anywhere to close</div>`;
    document.body.appendChild(overlay);
    const nameEl = overlay.querySelector('.picker-name');

    let ticks = 0;
    const maxTicks = 16;
    pickerCycle = setInterval(() => {
      ticks += 1;
      if (ticks >= maxTicks) {
        clearInterval(pickerCycle);
        pickerCycle = null;
        nameEl.textContent = chosen.name;
        nameEl.classList.add('final');
        beep();
      } else {
        nameEl.textContent = students[Math.floor(Math.random() * students.length)].name;
      }
    }, 90);

    overlay.addEventListener('click', closePicker);
  }

  // ------------------------------------------------------------ end screen
  function renderEnd(finished) {
    stopTimer();
    onEndScreen = true;
    const rows = leaderboard();
    const answered = revealed.filter(Boolean).length;
    const anyScores = rows.some((t) => t.correct || t.wrong);

    view.innerHTML = `
      <div class="player">
        <div class="player-question" style="justify-content:flex-start; padding-top:2rem">
          <h1 style="font-size:2.4rem">${finished ? '🏁 Drill complete!' : 'End drill?'}</h1>
          <div class="muted" style="font-size:1.15rem">${esc(drill.label)} — ${answered} of ${questions.length} questions revealed</div>
          ${
            anyScores
              ? `<table class="leaderboard">
                  <thead><tr><th class="rank">#</th><th>Student</th><th>Points</th><th>Correct</th><th>Missed</th></tr></thead>
                  <tbody>
                    ${rows
                      .map(
                        (t, i) =>
                          `<tr><td class="rank">${i === 0 && t.points > 0 ? '🏆' : i + 1}</td><td>${esc(t.name)}</td><td><b>${t.points}</b></td><td>${t.correct}</td><td>${t.wrong}</td></tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
              : '<div class="muted">No scores were recorded this round.</div>'
          }
          <div class="player-controls" style="justify-content:flex-start">
            ${!finished ? '<button class="btn btn-big" id="resume-btn">↩ Resume</button>' : ''}
            ${anyScores && !sessionSaved ? '<button class="btn btn-green btn-big" id="save-btn">💾 Save session</button>' : ''}
            ${sessionSaved ? '<span class="muted">Session saved ✓</span>' : ''}
            <button class="btn btn-big" id="exit-btn">🏠 Back to home</button>
          </div>
        </div>
      </div>
    `;

    const resume = view.querySelector('#resume-btn');
    if (resume) resume.addEventListener('click', renderQuestion);

    const save = view.querySelector('#save-btn');
    if (save) {
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await api.saveSession({
            label: drill.label,
            questionCount: questions.length,
            scores: rows
              .filter((t) => t.correct || t.wrong)
              .map((t) => ({ name: t.name, correct: t.correct, wrong: t.wrong, points: t.points })),
          });
          sessionSaved = true;
          toast('Session saved', 'success');
          renderEnd(finished);
        } catch (err) {
          save.disabled = false;
          toast(err.message, 'error');
        }
      });
    }

    view.querySelector('#exit-btn').addEventListener('click', () => {
      location.hash = '#/home';
    });
  }

  // -------------------------------------------------------------- keyboard
  function keyHandler(e) {
    if (e.target.matches('input, textarea, select')) return;
    if (onEndScreen) {
      // Navigation/reveal/picker shortcuts are inert on the end screen so a
      // stray key press can't silently mutate the drill or hide Resume.
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      return;
    }
    switch (e.key) {
      case ' ':
      case 'Enter':
        if (e.target.tagName === 'BUTTON') return; // let buttons behave normally
        e.preventDefault();
        reveal();
        break;
      case 'ArrowRight':
        next();
        break;
      case 'ArrowLeft':
        prev();
        break;
      case 'p':
      case 'P':
        pickStudent();
        break;
      case 'f':
      case 'F':
        toggleFullscreen();
        break;
      case 'Escape':
        // Escape is also the browser's exit-fullscreen key: when fullscreen is
        // active, let it just do that instead of interrupting the drill.
        if (document.fullscreenElement) break;
        renderEnd(false);
        break;
    }
  }
  document.addEventListener('keydown', keyHandler);

  // --------------------------------------------------------------- startup
  view.innerHTML = '<div class="empty-state"><span class="spinner"></span></div>';
  api
    .roster()
    .then((r) => {
      roster = r;
    })
    .catch(() => {})
    .finally(renderQuestion);

  return () => {
    document.removeEventListener('keydown', keyHandler);
    stopTimer();
    closePicker();
    activeDrill = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
