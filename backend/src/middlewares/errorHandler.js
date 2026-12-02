const multer = require('multer');
const { safeUnlink } = require('./upload');

function errorHandler(err, req, res, next) {
  if (req.file && req.file.path) {
    safeUnlink(req.file.path).catch(() => {});
  }

  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: '업로드 가능한 최대 파일 크기를 초과했습니다.' });
    }
    return res.status(400).json({ error: `파일 업로드 오류: ${err.message}` });
  }

  const status = err.status || err.statusCode || 500;
  if (status >= 500) {
    console.error('[Server Error]', err);
  }

  return res.status(status).json({
    error: status >= 500 ? '서버 내부 오류가 발생했습니다.' : err.message,
  });
}

module.exports = errorHandler;