const path = require('path');
const fs = require('fs');

// 로컬(backend/에서 npm run dev) 실행 시 루트 .env 자동 로드 (Docker 환경변수는 덮어쓰지 않음)
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const app = require('./app');
const { waitForDb } = require('./config/db');
const { STORAGE_ROOT } = require('./middlewares/upload');

const PORT = Number(process.env.PORT) || 4000;

function ensureStorageDirs() {
  for (const sub of ['videos', 'materials', 'popups', 'thumbnails']) {
    fs.mkdirSync(path.join(STORAGE_ROOT, sub), { recursive: true });
  }
}

async function start() {
  ensureStorageDirs();
  await waitForDb();
  app.listen(PORT, () => {
    console.log(`[Server] Express running on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
  });
}

start().catch((err) => {
  console.error('[Server] 기동 실패:', err);
  process.exit(1);
});