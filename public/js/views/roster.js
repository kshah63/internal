import { api } from '../api.js';
import { esc, toast, fmtDate } from '../util.js';

export async function renderClass(view) {
  const [roster, sessionsResp] = await Promise.all([api.roster(), api.sessions()]);
  let students = roster.students;

  view.innerHTML = `
    <h1>Class</h1>
    <p class="subtitle">Students in the roster appear in the drill scoreboard and the random picker.</p>

    <div class="grid-2">
      <div class="card">
        <h2 style="margin-top:0">Students</h2>
        <div class="row" style="margin-bottom:1rem">
          <input type="text" id="new-student" placeholder="Student name" style="flex:1" />
          <button class="btn btn-primary" id="add-student">＋ Add</button>
        </div>
        <div id="student-list"></div>
      </div>

      <div class="card">
        <h2 style="margin-top:0">Past sessions</h2>
        <div id="session-list"></div>
      </div>
    </div>
  `;

  const listHolder = view.querySelector('#student-list');
  const input = view.querySelector('#new-student');

  function renderStudents() {
    if (!students.length) {
      listHolder.innerHTML = '<div class="muted">No students yet — add your class above.</div>';
      return;
    }
    listHolder.innerHTML = students
      .map(
        (s) => `
      <div class="row spread" style="padding:0.5rem 0;border-bottom:1px solid var(--line)">
        <span style="font-weight:600">${esc(s.name)}</span>
        <button class="btn btn-ghost btn-danger" data-remove="${esc(s.id)}">✕</button>
      </div>`
      )
      .join('');
    listHolder.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = students.filter((s) => s.id !== btn.dataset.remove);
        await persist(next);
      });
    });
  }

  async function persist(next) {
    try {
      const saved = await api.saveRoster(next);
      students = saved.students;
      renderStudents();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  }

  async function addStudent() {
    const name = input.value.trim();
    if (!name) return;
    if (students.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      toast('That name is already in the roster', 'error');
      return;
    }
    if (students.length >= 60) {
      toast('Roster is limited to 60 students', 'error');
      return;
    }
    // Only clear the input once the save succeeded, so a failed save doesn't
    // eat the typed name.
    if (await persist([...students, { name }])) input.value = '';
    input.focus();
  }

  view.querySelector('#add-student').addEventListener('click', addStudent);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addStudent();
  });

  const sessions = sessionsResp.sessions || [];
  const sessionHolder = view.querySelector('#session-list');
  if (!sessions.length) {
    sessionHolder.innerHTML =
      '<div class="muted">No saved sessions yet. Finish a drill and hit “Save session”.</div>';
  } else {
    sessionHolder.innerHTML = sessions
      .map((s) => {
        const top = s.scores.slice().sort((a, b) => b.points - a.points)[0];
        return `
        <details style="padding:0.5rem 0;border-bottom:1px solid var(--line)">
          <summary style="cursor:pointer;font-weight:600">
            ${esc(s.label || 'Drill')} <span class="muted small">· ${fmtDate(s.date)} · ${s.questionCount} questions${top ? ` · 🏆 ${esc(top.name)}` : ''}</span>
          </summary>
          <table class="leaderboard" style="font-size:0.95rem;margin-top:0.5rem">
            <thead><tr><th>Student</th><th>Points</th><th>Correct</th><th>Missed</th></tr></thead>
            <tbody>
              ${s.scores
                .slice()
                .sort((a, b) => b.points - a.points)
                .map(
                  (sc) =>
                    `<tr><td>${esc(sc.name)}</td><td><b>${sc.points}</b></td><td>${sc.correct}</td><td>${sc.wrong}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </details>`;
      })
      .join('');
  }

  renderStudents();
}
