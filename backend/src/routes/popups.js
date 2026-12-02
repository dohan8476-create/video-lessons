const express = require('express');
const { pool } = require('../config/db');
const { requireAdmin } = require('../middlewares/auth');
const { createUploader, safeUnlink } = require('../middlewares/upload');

const router = express.Router();

const popupUpload = createUploader({
  dir: 'popups',
  exts: ['.png', '.jpg', '.jpeg', '.webp'],
  maxMB: 20,
});

function formatPopup(row) {
  return {
    id: row.id,
    title: row.title,
    imageUrl: row.image_url ? `/media/${row.image_url}` : null,
    isActive: !!row.is_active,
    createdAt: row.created_at,
  };
}

// GET /api/popups/active — 메인 화면 노출용 활성 팝업 1건 조회
router.get('/popups/active', async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, title, image_url
     FROM popups
     WHERE is_active = TRUE
     ORDER BY id DESC
     LIMIT 1`
  );

  const row = rows[0];
  if (!row) {
    return res.json({ popup: null });
  }

  return res.json({
    popup: {
      id: row.id,
      title: row.title,
      imageUrl: row.image_url ? `/media/${row.image_url}` : null,
    },
  });
});

// GET /api/admin/popups — 관리자 팝업 목록 조회
router.get('/admin/popups', requireAdmin, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, title, image_url, is_active, created_at
     FROM popups
     ORDER BY is_active DESC, id DESC`
  );

  return res.json({
    popups: rows.map(formatPopup),
  });
});

// POST /api/admin/popups — requireAdmin 선배치, isActive === 'true'일 때만 기존 활성 팝업 비활성화(트랜잭션)
router.post('/admin/popups', requireAdmin, popupUpload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: '팝업 이미지를 첨부해 주세요.' });
  }

  const { title, isActive } = req.body ?? {};
  const trimmedTitle = typeof title === 'string' ? title.trim() : '';

  if (!trimmedTitle) {
    await safeUnlink(req.file.path);
    return res.status(400).json({ error: '팝업 제목을 입력해 주세요.' });
  }
  if (trimmedTitle.length > 200) {
    await safeUnlink(req.file.path);
    return res.status(400).json({ error: '팝업 제목은 200자 이하로 입력해 주세요.' });
  }

  const activeFlag = isActive === 'true';
  const relPath = `popups/${req.file.filename}`;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    if (activeFlag) {
      await conn.query('UPDATE popups SET is_active = FALSE WHERE is_active = TRUE');
    }

    const [result] = await conn.query(
      'INSERT INTO popups (title, image_url, is_active) VALUES (?, ?, ?)',
      [trimmedTitle, relPath, activeFlag]
    );

    const [rows] = await conn.query(
      'SELECT id, title, image_url, is_active, created_at FROM popups WHERE id = ?',
      [result.insertId]
    );

    await conn.commit();

    return res.status(201).json({
      popup: formatPopup(rows[0]),
    });
  } catch (err) {
    await conn.rollback();
    await safeUnlink(req.file.path);
    throw err;
  } finally {
    conn.release();
  }
});

// PATCH /api/admin/popups/:id/activate — 기존 활성 팝업을 끄고 선택한 팝업 활성화(트랜잭션 1개 유지)
router.patch('/admin/popups/:id/activate', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: '유효하지 않은 팝업 ID입니다.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query(
      'SELECT id FROM popups WHERE id = ? FOR UPDATE',
      [id]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: '해당 팝업을 찾을 수 없습니다.' });
    }

    await conn.query('UPDATE popups SET is_active = FALSE WHERE is_active = TRUE');
    await conn.query('UPDATE popups SET is_active = TRUE WHERE id = ?', [id]);

    await conn.commit();
    return res.json({ ok: true, id });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
});

// PATCH /api/admin/popups/:id/deactivate — 팝업 비활성화
router.patch('/admin/popups/:id/deactivate', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: '유효하지 않은 팝업 ID입니다.' });
  }

  const [result] = await pool.query(
    'UPDATE popups SET is_active = FALSE WHERE id = ?',
    [id]
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: '해당 팝업을 찾을 수 없습니다.' });
  }

  return res.json({ ok: true, id });
});

module.exports = router;