const express = require('express');

const router = express.Router();

router.use(require('./auth'));
router.use(require('./courseList'));
router.use(require('./popups'));
router.use(require('./courses'));
router.use(require('./sections'));
router.use(require('./lessons'));
router.use(require('./reviews'));
router.use(require('./watch'));
router.use(require('./progress'));
router.use(require('./qna'));

module.exports = router;