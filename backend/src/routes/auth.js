const express = require('express');

const router = express.Router();

// Phase 1(담당 A)에서 signup, login, logout, verify-media 구현 예정
router.get('/auth/me', (req, res) => {
  res.json({ user: req.session?.user || null });
});

module.exports = router;