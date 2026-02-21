async function fetchJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error('Network error');
  return res.json();
}

async function renderCourses() {
  const el = document.getElementById('courses');
  if (!el) return;
  const courses = await fetchJSON('/api/courses');
  el.innerHTML = '';
  courses.forEach(c => {
    const div = document.createElement('div');
    div.className = 'course card';
    div.innerHTML = `<h3>${c.name}</h3>
      <p>Application fee: ₦${(c.applicationFee).toLocaleString()}</p>
      <p>Tuition: ₦${(c.tuition).toLocaleString()}</p>
      <p><a href="/apply.html?course=${c.id}">Apply</a></p>`;
    el.appendChild(div);
  });
}

async function populateApplyForm() {
  const sel = document.getElementById('courseSelect');
  if (!sel) return;
  const courses = await fetchJSON('/api/courses');
  sel.innerHTML = courses.map(c => `<option value="${c.id}">${c.name} — ₦${(c.applicationFee).toLocaleString()} app fee</option>`).join('');
  const params = new URLSearchParams(location.search);
  const courseParam = params.get('course');
  if (courseParam) sel.value = courseParam;
}

document.addEventListener('DOMContentLoaded', () => {
  renderCourses();
  populateApplyForm();

  const form = document.getElementById('applyForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const payload = { name: data.get('name'), email: data.get('email'), courseId: data.get('course') };
      try {
        const res = await fetchJSON('/api/apply', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(payload) });
        // create checkout session for application fee
        const sess = await fetchJSON('/api/create-checkout-session', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ applicationId: res.applicationId, type: 'application' }) });
        window.location = sess.url;
      } catch (err) {
        document.getElementById('msg').innerText = 'Failed to submit application.';
      }
    });
  }
});
