const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { requireLogin } = require('../middlewares/auth');
const { resolveSafePath } = require('../middlewares/upload');

const router = express.Router();

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}

// POST /api/auth/signup — 역할은 무조건 STUDENT 고정
router.post('/auth/signup', async (req, res) => {
  const { loginId, password, name } = req.body ?? {};
  const trimmedLoginId = typeof loginId === 'string' ? loginId.trim() : '';
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!trimmedLoginId || !rawPassword || !trimmedName) {
    return res.status(400).json({ error: '아이디, 비밀번호, 이름을 모두 입력해 주세요.' });
  }
  if (trimmedLoginId.length < 2 || trimmedLoginId.length > 50) {
    return res.status(400).json({ error: '아이디는 2자 이상 50자 이하로 입력해 주세요.' });
  }
  if (rawPassword.length < 4 || rawPassword.length > 100) {
    return res.status(400).json({ error: '비밀번호는 4자 이상 입력해 주세요.' });
  }
  if (trimmedName.length > 50) {
    return res.status(400).json({ error: '이름은 50자 이하로 입력해 주세요.' });
  }

  const passwordHash = await bcrypt.hash(rawPassword, 10);

  try {
    const [result] = await pool.query(
      'INSERT INTO users (login_id, password_hash, name, role) VALUES (?, ?, ?, ?)',
      [trimmedLoginId, passwordHash, trimmedName, 'STUDENT']
    );

    return res.status(201).json({
      id: result.insertId,
      loginId: trimmedLoginId,
      name: trimmedName,
      role: 'STUDENT',
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '이미 사용 중인 아이디입니다.' });
    }
    throw err;
  }
});

// POST /api/auth/login — 세션 고정 공격 방지를 위해 req.session.regenerate() 사용
router.post('/auth/login', async (req, res) => {
  const { loginId, password } = req.body ?? {};
  const trimmedLoginId = typeof loginId === 'string' ? loginId.trim() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!trimmedLoginId || !rawPassword) {
    return res.status(400).json({ error: '아이디와 비밀번호를 모두 입력해 주세요.' });
  }

  const [rows] = await pool.query(
    'SELECT id, login_id, password_hash, name, role FROM users WHERE login_id = ? LIMIT 1',
    [trimmedLoginId]
  );

  const userRow = rows[0];
  if (!userRow) {
    return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
  }

  const isValid = await bcrypt.compare(rawPassword, userRow.password_hash);
  if (!isValid) {
    return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
  }

  const sessionUser = {
    id: userRow.id,
    loginId: userRow.login_id,
    name: userRow.name,
    role: userRow.role,
  };

  await regenerateSession(req);
  req.session.user = sessionUser;
  await saveSession(req);

  return res.json({ user: sessionUser });
});

// POST /api/auth/logout — 세션 파기 및 connect.sid 쿠키 제거
router.post('/auth/logout', requireLogin, async (req, res) => {
  await destroySession(req);
  res.clearCookie('connect.sid', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
  });
  return res.json({ ok: true });
});

// GET /api/auth/me
router.get('/auth/me', (req, res) => {
  return res.json({ user: req.session?.user || null });
});

// GET /api/auth/verify-media — Nginx auth_request용 동영상 수강 권한 검증
router.get('/auth/verify-media', async (req, res) => {
  const user = req.session?.user;
  if (!user) {
    return res.sendStatus(401);
  }

  const rawUri = req.get('X-Original-URI') || '';
  const pathWithoutQuery = rawUri.split('?')[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathWithoutQuery);
  } catch {
    return res.sendStatus(403);
  }

  if (!decodedPath.startsWith('/media/')) {
    return res.sendStatus(403);
  }

  const relPath = decodedPath.slice('/media/'.length);
  if (!relPath.startsWith('videos/')) {
    return res.sendStatus(403);
  }

  try {
    resolveSafePath(relPath);
  } catch {
    return res.sendStatus(403);
  }

  if (user.role === 'ADMIN') {
    return res.sendStatus(200);
  }

  const [rows] = await pool.query(
    `SELECT 1
     FROM lessons l
     INNER JOIN sections s ON s.id = l.section_id
     INNER JOIN enrollments e ON e.course_id = s.course_id
     WHERE l.type = 'VIDEO'
       AND l.file_url = ?
       AND e.user_id = ?
     LIMIT 1`,
    [relPath, user.id]
  );

  if (rows.length === 0) {
    return res.sendStatus(403);
  }

  return res.sendStatus(200);
});

module.exports = router;