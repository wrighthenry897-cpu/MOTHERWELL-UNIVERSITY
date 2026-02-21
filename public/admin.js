let allApps = [];
let currentFilter = 'all';

document.getElementById('loadBtn').addEventListener('click', async () => {
  const token = document.getElementById('adminToken').value.trim();
  if (!token) return alert('Enter admin token');
  try {
    const res = await fetch('/api/admin/applications', { headers: { 'x-admin-token': token } });
    if (!res.ok) throw new Error('Unauthorized');
    allApps = await res.json();
    renderApps();
  } catch (err) {
    alert('Failed to load applications');
  }
});

// Filter buttons
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.getAttribute('data-filter');
    renderApps();
  });
});

function renderApps() {
  const filtered = currentFilter === 'all' ? allApps : allApps.filter(a => a.status === currentFilter);
  const out = document.getElementById('apps');
  out.innerHTML = '';

  if (filtered.length === 0) {
    out.innerHTML = '<p style="color: #999; text-align: center;">No applications found</p>';
    return;
  }

  filtered.forEach(a => {
    const d = document.createElement('div');
    d.className = 'card app-card';
    const paidInfo = a.lastPayment ? `<p>Last payment: ₦${(a.lastPayment.amount).toLocaleString()} at ${new Date(a.lastPayment.paidAt).toLocaleString()}</p>` : '';
    const emailStatus = a.lastEmailStatus ? `<p style="color:${a.lastEmailStatus.status === 'sent' ? 'green' : 'red'}">📧 Last email: ${a.lastEmailStatus.status} (${a.lastEmailStatus.type}) at ${new Date(a.lastEmailStatus.ts).toLocaleString()}</p>` : '<p style="color:gray">📧 No email sent yet</p>';
    const statusClass = `status-${a.status}`;
    
    d.innerHTML = `<h3>${a.name} — ${a.courseName}</h3>
      <p>${a.email}</p>
      <p>Status: <span class="status-badge ${statusClass}">${a.status}</span></p>
      <p>Applied: ${new Date(a.createdAt).toLocaleString()}</p>
      ${paidInfo}
      ${emailStatus}
      ${a.rejectionReason ? `<p style="color: #721c24;"><strong>Rejection reason:</strong> ${a.rejectionReason}</p>` : ''}
      <div class="app-actions">
        ${a.status === 'pending' ? `<button class="btn-approve" data-id="${a.id}">✓ Approve</button>` : ''}
        ${a.status !== 'rejected' && a.status !== 'paid' ? `<button class="btn-reject" data-id="${a.id}">✗ Reject</button>` : ''}
        <button class="btn-resend" data-id="${a.id}" data-type="application">Resend App Email</button>
        <button class="btn-resend" data-id="${a.id}" data-type="payment">Resend Payment</button>
      </div>`;
    out.appendChild(d);
  });

  // Attach handlers
  document.querySelectorAll('.btn-approve').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (confirm('Approve this application?')) {
        await approveApp(btn.getAttribute('data-id'));
      }
    });
  });

  document.querySelectorAll('.btn-reject').forEach(btn => {
    btn.addEventListener('click', async () => {
      const reason = prompt('Rejection reason:', 'Application does not meet requirements');
      if (reason !== null) {
        await rejectApp(btn.getAttribute('data-id'), reason);
      }
    });
  });

  document.querySelectorAll('.btn-resend').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const type = btn.getAttribute('data-type');
      await resend(id, type === 'payment' ? 'payment' : 'application');
    });
  });
}

async function approveApp(applicationId) {
  const token = document.getElementById('adminToken').value.trim();
  if (!token) return alert('Enter admin token');
  try {
    const res = await fetch(`/api/admin/applications/${applicationId}/approve`, {
      method: 'POST',
      headers: { 'x-admin-token': token }
    });
    if (!res.ok) throw new Error('Failed');
    alert('Application approved');
    const idx = allApps.findIndex(a => a.id === applicationId);
    if (idx !== -1) allApps[idx].status = 'approved';
    renderApps();
  } catch (e) {
    alert('Failed to approve: ' + (e.message || e));
  }
}

async function rejectApp(applicationId, reason) {
  const token = document.getElementById('adminToken').value.trim();
  if (!token) return alert('Enter admin token');
  try {
    const res = await fetch(`/api/admin/applications/${applicationId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ reason })
    });
    if (!res.ok) throw new Error('Failed');
    alert('Application rejected');
    const idx = allApps.findIndex(a => a.id === applicationId);
    if (idx !== -1) {
      allApps[idx].status = 'rejected';
      allApps[idx].rejectionReason = reason;
    }
    renderApps();
  } catch (e) {
    alert('Failed to reject: ' + (e.message || e));
  }
}

async function resend(applicationId, type) {
  const token = document.getElementById('adminToken').value.trim();
  if (!token) return alert('Enter admin token');
  try {
    const res = await fetch('/api/admin/resend-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ applicationId, type })
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j && j.error ? j.error : 'Failed');
    }
    alert('Email resent');
  } catch (e) {
    alert('Resend failed: ' + (e.message || e));
  }
}
