const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const { pool } = require('./config/db');
const { STORAGE_ROOT } = require('./middlewares/upload');
const errorHandler = require('./middlewares/errorHandler');
const apiRouter = require('./routes');

const app = express();

app.set('trust proxy', 1);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionStore = new MySQLStore({}, pool);

app.use(
  session({
    name: 'connect.sid',
    secret: process.env.SESSION_SECRET || 'dev-session-secret-change-me',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 1000 * 60 * 60 * 24,
    },
  })
);

// 로컬 개발(Vite 프록시) 전용 /media 정적 서빙 (프로덕션은 Nginx 전담, materials는 차단)
if (process.env.NODE_ENV !== 'production') {
  app.use('/media/materials', (req, res) => {
    res.status(403).json({ error: '강의자료는 다운로드 API를 통해서만 접근할 수 있습니다.' });
  });
  app.use('/media', express.static(STORAGE_ROOT));
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.use('/api', apiRouter);

app.use('/api', (req, res) => {
  res.status(404).json({ error: '요청한 API 경로를 찾을 수 없습니다.' });
});

app.use(errorHandler);

module.exports = app;