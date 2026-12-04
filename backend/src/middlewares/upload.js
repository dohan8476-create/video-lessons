const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const STORAGE_ROOT = path.resolve(
  process.env.STORAGE_DIR || path.join(__dirname, '../../../storage')
);

const DEFAULT_MIMES = {
  '.mp4': ['video/mp4'],
  '.zip': [
    'application/zip',
    'application/x-zip-compressed',
    'multipart/x-zip',
    'application/octet-stream', // Windows 브라우저 일부 환경 대응
  ],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
};

const BLOCKED_EXTS = new Set(['.svg', '.html', '.htm', '.js', '.exe', '.sh']);

function resolveSafePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    const err = new Error('유효하지 않은 파일 경로입니다.');
    err.status = 400;
    throw err;
  }
  const fullPath = path.resolve(STORAGE_ROOT, relPath);
  if (!fullPath.startsWith(STORAGE_ROOT + path.sep)) {
    const err = new Error('허용되지 않은 저장소 경로 접근입니다.');
    err.status = 400;
    throw err;
  }
  return fullPath;
}

//db 저장용 상대경로로 변환
function toStoredPath(absPath) {
  return path.relative(STORAGE_ROOT, absPath).split(path.sep).join('/');
}

async function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code === 'ENOENT') return;
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      console.warn(`[safeUnlink] 파일 잠금으로 삭제 보류: ${filePath} (${err.code})`);
      return;
    }
    throw err;
  }
}

function sanitizeOriginalName(originalname = 'file') {
  // Phase 0에서 한글 파일 업로드·다운로드 테스트 후 이중 변환 시 latin1 변환 제거
  const decoded = Buffer.from(originalname, 'latin1').toString('utf8');
  return path.basename(decoded).replace(/[\0\r\n]/g, '').trim() || 'file';
}

function createUploader({ dir, exts, mimes, maxMB = 490 }) {
  const allowedExts = exts.map((e) => e.toLowerCase());
  const allowedMimes =
    mimes ||
    allowedExts.flatMap((ext) => DEFAULT_MIMES[ext] || []);

  const staticDestDir = typeof dir === 'function' ? null : resolveSafePath(dir);

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const destDir = staticDestDir || resolveSafePath(dir(file, ext));
        fs.mkdirSync(destDir, { recursive: true });
        cb(null, destDir);
        } catch (err) {
        cb(err);
        }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (BLOCKED_EXTS.has(ext) || !allowedExts.includes(ext)) {
      const err = new Error(`허용되지 않는 파일 형식입니다. (${allowedExts.join(', ')})`);
      err.status = 400;
      return cb(err);
    }
    if (allowedMimes.length > 0 && !allowedMimes.includes(file.mimetype)) {
      const err = new Error('파일 확장자와 MIME 형식이 일치하지 않습니다.');
      err.status = 400;
      return cb(err);
    }
    file.decodedOriginalName = sanitizeOriginalName(file.originalname);
    return cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxMB * 1024 * 1024 },
  });
}

module.exports = {
  STORAGE_ROOT,
  resolveSafePath,
  toStoredPath,
  safeUnlink,
  sanitizeOriginalName,
  createUploader,
};