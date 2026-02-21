const express = require('express');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');

dotenv.config();

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admintoken123';
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY || '';
const PAYSTACK_PUBLIC = process.env.PAYSTACK_PUBLIC_KEY || '';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';

// Paystack API endpoints
const PAYSTACK_BASE = 'https://api.paystack.co';
const paystackClient = axios.create({
  baseURL: PAYSTACK_BASE,
  headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` }
});

// Nodemailer setup
const nodemailer = require('nodemailer');
let transporter = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
// SendGrid support (preferred if configured)
let sgMail = null;
if (process.env.SENDGRID_API_KEY) {
  try {
    sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
  } catch (e) {
    console.warn('Failed to load @sendgrid/mail, falling back to SMTP if available');
    sgMail = null;
  }
}

async function sendEmail(to, subject, text, html) {
  const from = process.env.FROM_EMAIL || process.env.SENDGRID_FROM || 'no-reply@example.com';
  if (sgMail) {
    try {
      await sgMail.send({ to, from, subject, text, html });
      return { ok: true };
    } catch (e) {
      console.error('SendGrid send failed, falling back to SMTP', e && e.message);
      return { ok: false, error: e && e.message };
    }
  }
  if (transporter) {
    try {
      await transporter.sendMail({ from, to, subject, text, html });
      return { ok: true };
    } catch (e) {
      console.error('Failed to send email via SMTP', e && e.message);
      return { ok: false, error: e && e.message };
    }
  } else {
    console.warn('No email transport configured — not sending email to', to);
    return { ok: false, error: 'no transport configured' };
  }
}

function logEmail(applicationId, type, to, result) {
  try {
    const apps = readApps();
    const idx = apps.findIndex(a => a.id === applicationId);
    if (idx === -1) return;
    if (!Array.isArray(apps[idx].emailLogs)) apps[idx].emailLogs = [];
    apps[idx].emailLogs.push({ type, to, status: result && result.ok ? 'sent' : 'failed', error: result && result.error ? String(result.error) : null, ts: new Date().toISOString() });
    apps[idx].lastEmailStatus = apps[idx].emailLogs[apps[idx].emailLogs.length - 1];
    writeApps(apps);
  } catch (e) {
    console.error('Failed to log email', e && e.message);
  }
}

const app = express();
 // keep raw body for webhook verification while still parsing JSON for other routes
 app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf } }));
app.use(cors());

const DATA_DIR = path.join(__dirname, 'data');
const APPS_FILE = path.join(DATA_DIR, 'applications.json');
const OTP_FILE = path.join(DATA_DIR, 'otp.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(APPS_FILE)) fs.writeFileSync(APPS_FILE, '[]');
if (!fs.existsSync(OTP_FILE)) fs.writeFileSync(OTP_FILE, '{}');

function readApps() {
  return JSON.parse(fs.readFileSync(APPS_FILE, 'utf8') || '[]');
}

function writeApps(arr) {
  fs.writeFileSync(APPS_FILE, JSON.stringify(arr, null, 2));
}

function readOTPs() {
  return JSON.parse(fs.readFileSync(OTP_FILE, 'utf8') || '{}');
}

function writeOTPs(obj) {
  fs.writeFileSync(OTP_FILE, JSON.stringify(obj, null, 2));
}

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function storeOTP(email, otp) {
  const otps = readOTPs();
  otps[email] = { code: otp, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 10*60*1000).toISOString(), verified: false };
  writeOTPs(otps);
}

function verifyOTP(email, code) {
  const otps = readOTPs();
  const otp = otps[email];
  if (!otp) return { ok: false, error: 'No OTP found for this email' };
  if (new Date() > new Date(otp.expiresAt)) return { ok: false, error: 'OTP has expired' };
  if (otp.code !== code) return { ok: false, error: 'Invalid OTP' };
  otp.verified = true;
  writeOTPs(otps);
  return { ok: true };
}
  fs.writeFileSync(APPS_FILE, JSON.stringify(arr, null, 2));
}

// Simple course data (amounts in Naira/NGN)
const COURSES = [
  { id: 'nursing-diploma', name: 'Nursing Diploma', applicationFee: 50000, tuition: 500000 },
  { id: 'nursing-degree', name: 'BSc Nursing', applicationFee: 75000, tuition: 1500000 }
];

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/courses', (req, res) => {
  res.json(COURSES);
});

// Admin-protected endpoint to list applications
function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'] || req.query.token;
  if (!token || token !== ADMIN_TOKEN) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

app.get('/api/admin/applications', requireAdmin, (req, res) => {
  const apps = readApps();
  res.json(apps);
});

// Admin: approve application
app.post('/api/admin/applications/:id/approve', requireAdmin, (req, res) => {
  const apps = readApps();
  const appIndex = apps.findIndex(a => a.id === req.params.id);
  if (appIndex === -1) return res.status(404).json({ error: 'Application not found' });
  
  const application = apps[appIndex];
  application.status = 'approved';
  application.approvedAt = new Date().toISOString();
  writeApps(apps);
  
  // Send approval email
  (async () => {
    const r = await sendEmail(application.email,
      `Application Approved — ${application.courseName}`,
      `Hello ${application.name},\n\nCongratulations! Your application for ${application.courseName} has been approved. You may now proceed with full tuition payment.\n\nBest regards,\nNursing University`,
      `<p>Hello ${application.name},</p><p><strong>Congratulations!</strong> Your application for <strong>${application.courseName}</strong> has been approved.</p><p>You may now proceed with full tuition payment.</p><p>Best regards,<br/>Nursing University</p>`
    );
    try { logEmail(application.id, 'approval', application.email, r); } catch (e) { console.error('logEmail', e && e.message); }
  })();
  
  res.json({ ok: true, message: 'Application approved' });
});

// Admin: reject application
app.post('/api/admin/applications/:id/reject', requireAdmin, (req, res) => {
  const { reason } = req.body || {};
  const apps = readApps();
  const appIndex = apps.findIndex(a => a.id === req.params.id);
  if (appIndex === -1) return res.status(404).json({ error: 'Application not found' });
  
  const application = apps[appIndex];
  application.status = 'rejected';
  application.rejectionReason = reason || 'Application does not meet requirements';
  application.rejectedAt = new Date().toISOString();
  writeApps(apps);
  
  // Send rejection email
  (async () => {
    const r = await sendEmail(application.email,
      `Application Status Update — ${application.courseName}`,
      `Hello ${application.name},\n\nThank you for your application to ${application.courseName}. Unfortunately, at this time, we are unable to proceed with your application.\n\nReason: ${application.rejectionReason}\n\nBest regards,\nNursing University`,
      `<p>Hello ${application.name},</p><p>Thank you for your application to <strong>${application.courseName}</strong>. Unfortunately, at this time, we are unable to proceed with your application.</p><p><strong>Reason:</strong> ${application.rejectionReason}</p><p>Best regards,<br/>Nursing University</p>`
    );
    try { logEmail(application.id, 'rejection', application.email, r); } catch (e) { console.error('logEmail', e && e.message); }
  })();
  
  res.json({ ok: true, message: 'Application rejected' });
});

// Admin: resend emails (application confirmation or payment receipt)
app.post('/api/admin/resend-email', requireAdmin, (req, res) => {
  const { applicationId, type } = req.body || {};
  if (!applicationId || !type) return res.status(400).json({ error: 'Missing applicationId or type' });

  const apps = readApps();
  const appIndex = apps.findIndex(a => a.id === applicationId);
  if (appIndex === -1) return res.status(404).json({ error: 'Application not found' });

  const application = apps[appIndex];

  try {
    if (type === 'application') {
      const course = COURSES.find(c => c.id === application.courseId) || { name: application.courseName };
      (async () => {
        const r = await sendEmail(application.email,
          `Application confirmation — ${course.name}`,
          `Hello ${application.name},\n\nThis is a copy of your application confirmation (${application.id}) for ${course.name}. Please complete the application fee to finalise your application.\n\nThank you.`,
          `<p>Hello ${application.name},</p><p>This is a copy of your application confirmation (${application.id}) for <strong>${course.name}</strong>. Please complete the application fee to finalise your application.</p><p>Thank you.</p>`
        );
        try { logEmail(application.id, 'application', application.email, r); } catch (e) { console.error('logEmail', e && e.message); }
      })();
      return res.json({ ok: true, message: 'Application email resent' });
    }

    if (type === 'payment') {
      const last = application.lastPayment || null;
      if (!last) return res.status(400).json({ error: 'No payment record for this application' });
      const amount = (last.amount/100).toFixed(2);
      const subj = `Payment receipt — ${application.courseName}`;
      const text = `Hello ${application.name},\n\nThis is a copy of your payment receipt for ${application.courseName}. Amount: ${amount} ${last.currency}. Status: ${application.status}.\n\nThank you.`;
      const html = `<p>Hello ${application.name},</p><p>This is a copy of your payment receipt for <strong>${application.courseName}</strong>. Amount: <strong>${amount} ${last.currency.toUpperCase()}</strong>. Status: <strong>${application.status}</strong>.</p><p>Thank you.</p>`;
      (async () => {
        const r = await sendEmail(application.email, subj, text, html);
        try { logEmail(application.id, 'payment', application.email, r); } catch (e) { console.error('logEmail', e && e.message); }
        if (ADMIN_EMAIL) await sendEmail(ADMIN_EMAIL, `Payment receipt resent — ${application.name}`, `Resent payment receipt for ${application.name} (${application.email})`, `<p>Application: ${application.id}</p><p>Amount: ${amount} ${last.currency}</p>`);
      })();
      return res.json({ ok: true, message: 'Payment receipt resent' });
    }

    return res.status(400).json({ error: 'Unknown type' });
  } catch (e) {
    console.error('Failed to resend email', e && e.message);
    return res.status(500).json({ error: 'Failed to resend email' });
  }
});

// Paystack webhook endpoint
app.post('/webhook', (req, res) => {
  // Verify Paystack signature
  const hash = crypto.createHmac('sha512', PAYSTACK_SECRET)
    .update(JSON.stringify(req.body))
    .digest('hex');
  
  if (hash !== req.headers['x-paystack-signature']) {
    console.error('Invalid Paystack signature');
    return res.status(400).send('Invalid signature');
  }

  const event = req.body;
  if (event.event === 'charge.success') {
    const data = event.data || {};
    const metadata = data.metadata || {};
    const applicationId = metadata.applicationId;
    const type = metadata.type;
    
    if (applicationId) {
      const apps = readApps();
      const idx = apps.findIndex(a => a.id === applicationId);
      if (idx !== -1) {
        if (type === 'application') apps[idx].status = 'application_paid';
        if (type === 'tuition') apps[idx].status = 'paid';
        apps[idx].lastPayment = { amount: data.amount, currency: 'NGN', paidAt: new Date().toISOString(), reference: data.reference };
        writeApps(apps);
        // send emails to applicant and admin
        const applicant = apps[idx];
        const to = applicant.email;
        const amountUSD = (data.amount / 100).toFixed(2);
        const subj = type === 'application' ? `Application fee paid — ${applicant.courseName}` : `Tuition payment received — ${applicant.courseName}`;
        const bodyText = `Hello ${applicant.name},\n\nWe have received your payment (NGN ${amountUSD}) for ${applicant.courseName}. Status: ${apps[idx].status}.\n\nThank you.`;
        const bodyHtml = `<p>Hello ${applicant.name},</p><p>We have received your payment <strong>NGN ${amountUSD}</strong> for <strong>${applicant.courseName}</strong>. Status: <strong>${apps[idx].status}</strong>.</p><p>Thank you.</p>`;
        (async () => {
          const r = await sendEmail(to, subj, bodyText, bodyHtml);
          try { logEmail(applicationId, 'payment', to, r); } catch (e) { console.error('logEmail', e && e.message); }
          if (ADMIN_EMAIL) {
            await sendEmail(ADMIN_EMAIL, `Payment received — ${applicant.name}`, `Payment for ${applicant.name} (${applicant.email}) - ${subj}`, `<p>Applicant: ${applicant.name} (${applicant.email})</p><p>${subj}</p>`);
          }
        })();
      }
    }
  }

  res.json({ ok: true });
});

// Send OTP to email
app.post('/api/send-otp', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Missing email' });
  
  const otp = generateOTP();
  storeOTP(email, otp);
  
  // Send OTP via email
  (async () => {
    const result = await sendEmail(email,
      'Verify Your Email - Nursing University',
      `Your verification code is: ${otp}\n\nThis code will expire in 10 minutes.`,
      `<p>Your verification code is:</p><h2 style="font-family: monospace; letter-spacing: 2px;">${otp}</h2><p>This code will expire in 10 minutes.</p>`
    );
    if (!result.ok) console.error('Failed to send OTP', result.error);
  })();
  
  res.json({ ok: true, message: 'OTP sent to email' });
});

// Verify OTP
app.post('/api/verify-otp', (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: 'Missing email or code' });
  
  const result = verifyOTP(email, code);
  if (!result.ok) return res.status(400).json(result);
  
  res.json({ ok: true, message: 'Email verified' });
});

app.post('/api/apply', (req, res) => {
  const { name, email, courseId } = req.body;
  if (!name || !email || !courseId) return res.status(400).json({ error: 'Missing fields' });
  
  // Check if email is verified
  const otps = readOTPs();
  const otp = otps[email];
  if (!otp || !otp.verified) return res.status(400).json({ error: 'Email not verified. Please verify your email first.' });
  
  const course = COURSES.find(c => c.id === courseId);
  if (!course) return res.status(400).json({ error: 'Invalid course' });

  const apps = readApps();
  const application = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
    name,
    email,
    courseId,
    courseName: course.name,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  apps.push(application);
  writeApps(apps);
  // send email confirming application received (pending payment) and log result
  (async () => {
    const result = await sendEmail(email,
      `Application received — ${course.name}`,
      `Hello ${name},\n\nWe received your application (${application.id}) for ${course.name}. Please complete the application fee to finalise your application.\n\nThank you.`,
      `<p>Hello ${name},</p><p>We received your application (${application.id}) for <strong>${course.name}</strong>. Please complete the application fee to finalise your application.</p><p>Thank you.</p>`
    );
    try { logEmail(application.id, 'application', email, result); } catch (e) { console.error('logEmail error', e && e.message); }
  })();

  res.json({ applicationId: application.id, applicationFee: course.applicationFee, tuition: course.tuition });
});

app.post('/api/create-checkout-session', async (req, res) => {
  const { applicationId, type } = req.body;
  if (!applicationId || !type) return res.status(400).json({ error: 'Missing applicationId or type' });

  const apps = readApps();
  const application = apps.find(a => a.id === applicationId);
  if (!application) return res.status(404).json({ error: 'Application not found' });

  const course = COURSES.find(c => c.id === application.courseId);
  if (!course) return res.status(400).json({ error: 'Course not found' });

  const amount = type === 'application' ? course.applicationFee : course.tuition;
  const callbackUrl = `${req.protocol}://${req.get('host')}/success.html?appId=${applicationId}`;

  try {
    const response = await paystackClient.post('/transaction/initialize', {
      email: application.email,
      amount: amount,
      metadata: { applicationId, type },
      callback_url: callbackUrl
    });
    
    if (response.data.status) {
      res.json({ url: response.data.data.authorization_url });
    } else {
      res.status(500).json({ error: 'Failed to initialize payment' });
    }
  } catch (err) {
    console.error('Paystack error:', err.message);
    res.status(500).json({ error: 'Payment initialization failed' });
  }
});

app.get('/api/application/:id', (req, res) => {
  const apps = readApps();
  const application = apps.find(a => a.id === req.params.id);
  if (!application) return res.status(404).json({ error: 'Not found' });
  res.json(application);
});

// success endpoint (Paystack callback)
app.get('/success', async (req, res) => {
  const reference = req.query.reference;
  const applicationId = req.query.appId;
  if (!reference || !applicationId) return res.redirect('/');

  try {
    // Verify payment with Paystack
    const response = await paystackClient.get(`/transaction/verify/${reference}`);
    if (response.data.status && response.data.data.status === 'success') {
      const apps = readApps();
      const appIndex = apps.findIndex(a => a.id === applicationId);
      if (appIndex !== -1) {
        const metadata = response.data.data.metadata || {};
        if (metadata.type === 'application') apps[appIndex].status = 'application_paid';
        if (metadata.type === 'tuition') apps[appIndex].status = 'paid';
        apps[appIndex].lastPayment = { amount: response.data.data.amount, currency: 'NGN', paidAt: new Date().toISOString(), reference: response.data.data.reference };
        writeApps(apps);
      }
    }
  } catch (e) {
    console.error('Failed to verify Paystack payment', e.message);
  }
  res.sendFile(path.join(__dirname, 'public', 'success.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
