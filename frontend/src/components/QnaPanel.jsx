import { startTransition, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Play, Plus } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import useLeaveGuard from '../hooks/useLeaveGuard';
import { formatDateTime, formatTime, splitTimestamps } from '../utils/time';
import styles from './QnaPanel.module.css';

const MAX_TITLE = 200; // 백엔드 qna.js와 같은 제한
const MAX_TEXT = 5000;
const LEAVE_MESSAGE = '작성 중인 내용이 있어요. 이동하면 내용이 사라져요. 이동할까요?';
const HIGHLIGHT_MS = 2400;

const FILTERS = [
  { value: 'all', label: '전체' },
  { value: 'waiting', label: '답변 대기' },
  { value: 'answered', label: '답변 완료' },
];

function isAnswered(question) {
  return question.answerContent != null && question.answerContent !== '';
}

function errorMessage(err, fallback) {
  return err.response?.data?.error || fallback;
}

function isLoginExpired(err) {
  return err.response?.status === 401;
}

// 로그인 만료로 등록하지 못한 질문 초안을 이 탭(sessionStorage)에 잠시 보관했다가,
// 다시 로그인해 같은 강의로 돌아오면 한 번 불러옴
const DRAFT_KEY_PREFIX = 'lms.qnaDraft.';

function saveQuestionDraft(lessonId, title, content) {
  try {
    if (title.trim() || content.trim()) {
      sessionStorage.setItem(DRAFT_KEY_PREFIX + lessonId, JSON.stringify({ title, content }));
    } else {
      sessionStorage.removeItem(DRAFT_KEY_PREFIX + lessonId);
    }
  } catch {
    // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 화면의 입력값만 유지
  }
}

function clearQuestionDraft(lessonId) {
  try {
    sessionStorage.removeItem(DRAFT_KEY_PREFIX + lessonId);
  } catch {
    // 무시
  }
}

function takeQuestionDraft(lessonId) {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY_PREFIX + lessonId);
    if (!raw) return null;
    sessionStorage.removeItem(DRAFT_KEY_PREFIX + lessonId);
    const draft = JSON.parse(raw);
    if (typeof draft?.title !== 'string' || typeof draft?.content !== 'string') return null;
    return { title: draft.title.slice(0, MAX_TITLE), content: draft.content.slice(0, MAX_TEXT) };
  } catch {
    return null;
  }
}

// 본문의 [mm:ss]를 누르면 영상이 그 위치로 이동하는 버튼으로 바꿔 보여줌
function TimestampText({ text, onSeek }) {
  return splitTimestamps(text).map((part, index) =>
    part.type === 'time' ? (
      <button
        key={index}
        type="button"
        className={styles.stamp}
        onClick={() => onSeek?.(part.seconds)}
        aria-label={`영상 ${part.label} 위치로 이동`}
      >
        <Play size={10} fill="currentColor" aria-hidden="true" />
        {part.label}
      </button>
    ) : (
      <span key={index}>{part.value}</span>
    )
  );
}

function Counter({ length, max }) {
  return (
    <span className={length > max * 0.9 ? styles.counterNear : styles.counter}>
      {length}/{max}
    </span>
  );
}

function emptyText(filter, onlyMine, isAdmin, total) {
  if (total === 0) {
    return isAdmin
      ? '아직 질문이 없어요. 수강생이 질문을 남기면 여기에 보여요.'
      : '아직 질문이 없어요. 강의를 보다가 궁금한 점이 생기면 질문을 남겨 보세요.';
  }
  if (filter === 'waiting') return onlyMine ? '답변을 기다리는 내 질문이 없어요.' : '답변을 기다리는 질문이 없어요.';
  if (filter === 'answered') return onlyMine ? '답변이 달린 내 질문이 없어요.' : '아직 답변이 달린 질문이 없어요.';
  return '내가 남긴 질문이 없어요.';
}

/**
 * [C] Q&A 패널: 수강생은 질문 작성, 관리자는 질문마다 단일 답변 작성/수정 (대댓글 없음, 명세 6.3)
 */
export default function QnaPanel({ lessonId, getCurrentTime, onSeek, onDraftChange }) {
  const { user, setUser } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const formId = useId();
  const navigate = useNavigate();

  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [filter, setFilter] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [highlightId, setHighlightId] = useState(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [loginExpired, setLoginExpired] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const titleRef = useRef(null);
  const contentRef = useRef(null);

  const [answeringId, setAnsweringId] = useState(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [answerSaving, setAnswerSaving] = useState(false);
  const [answerError, setAnswerError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    client
      .get(`/lessons/${lessonId}/questions`)
      .then(({ data }) => {
        if (active) setQuestions(data.questions || []);
      })
      .catch((err) => {
        if (active) setLoadError(errorMessage(err, '질문 목록을 불러오지 못했어요.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lessonId, reloadKey]);

  // 작성 중인 질문·답변이 있으면 이탈 경고 + WatchPage에 알림(다음 강의 자동 재생 보류)
  const answeringQuestion = questions.find((q) => q.id === answeringId) ?? null;
  const questionHasText = composerOpen && (title.trim() !== '' || content.trim() !== '');
  // 로그인 만료로 초안을 브라우저에 보관해 둔 동안에는 이탈 경고 없이 다시 로그인하러 갈 수 있게 함
  const questionDirty = questionHasText && !loginExpired;
  const answerDirty =
    answeringQuestion !== null && answerDraft.trim() !== (answeringQuestion.answerContent ?? '').trim();
  const hasDraft = questionDirty || answerDirty;

  useLeaveGuard(hasDraft, LEAVE_MESSAGE);
  useEffect(() => {
    onDraftChange?.(hasDraft);
  }, [hasDraft, onDraftChange]);

  // 작성 폼이 열려 있는 동안 '시점 넣기' 버튼에 현재 재생 시점을 보여줌
  useEffect(() => {
    if (!composerOpen || !getCurrentTime) return undefined;
    const tick = () => setCurrentSec(Math.floor(getCurrentTime()));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [composerOpen, getCurrentTime]);

  useEffect(() => {
    if (composerOpen) titleRef.current?.focus();
  }, [composerOpen]);

  // 로그인 만료 전에 쓰던 질문이 있으면 작성 폼에 다시 채워 줌
  useEffect(() => {
    if (isAdmin) return;
    const saved = takeQuestionDraft(lessonId);
    if (!saved) return;
    setTitle(saved.title);
    setContent(saved.content);
    setComposerOpen(true);
    setDraftRestored(true);
  }, [lessonId, isAdmin]);

  // 만료 안내가 떠 있는 동안 더 고친 내용도 계속 보관
  useEffect(() => {
    if (loginExpired) saveQuestionDraft(lessonId, title, content);
  }, [loginExpired, lessonId, title, content]);

  useEffect(() => {
    if (highlightId === null) return undefined;
    const timer = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  const mineBase = onlyMine ? questions.filter((q) => q.isMine) : questions;
  const counts = {
    all: mineBase.length,
    waiting: mineBase.filter((q) => !isAnswered(q)).length,
    answered: mineBase.filter(isAnswered).length,
  };
  const visible = mineBase.filter((q) => filter === 'all' || (filter === 'answered') === isAnswered(q));

  const toggleExpanded = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const closeComposer = () => {
    if (questionHasText && !window.confirm('작성 중인 질문을 지울까요?')) return;
    setComposerOpen(false);
    setTitle('');
    setContent('');
    setFormError('');
    setLoginExpired(false);
    setDraftRestored(false);
    clearQuestionDraft(lessonId);
  };

  // 세션이 이미 끝났으므로 화면의 로그인 상태도 비우고, 돌아올 주소와 안내를 들고 로그인 페이지로 이동
  // React Router는 주소 변경을 transition으로 반영하므로 로그인 상태 초기화도 같은 transition에 묶음
  // (따로 반영되면 RouteGuard가 먼저 /login으로 바꿔 이동해 안내 문구(state)가 사라짐)
  const goToLogin = () => {
    navigate('/login', {
      state: { from: `/watch/${lessonId}`, message: '로그인이 만료됐어요. 다시 로그인해 주세요.' },
    });
    startTransition(() => setUser(null));
  };

  const insertTimestamp = () => {
    const el = contentRef.current;
    const stamp = `[${formatTime(getCurrentTime ? getCurrentTime() : 0)}] `;
    const start = el ? el.selectionStart : content.length;
    const end = el ? el.selectionEnd : content.length;
    const next = content.slice(0, start) + stamp + content.slice(end);
    if (next.length > MAX_TEXT) return;
    setContent(next);
    window.requestAnimationFrame(() => {
      if (!el) return;
      const caret = start + stamp.length;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle || !trimmedContent) {
      setFormError('제목과 내용을 모두 입력해 주세요.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      // 로그인 만료(401) 시 바로 로그인 페이지로 넘어가 초안이 사라지지 않도록 직접 처리
      const { data } = await client.post(
        `/lessons/${lessonId}/questions`,
        { title: trimmedTitle, content: trimmedContent },
        { skipAuthRedirect: true }
      );
      setQuestions((prev) => [data.question, ...prev]);
      setComposerOpen(false);
      setTitle('');
      setContent('');
      setLoginExpired(false);
      setDraftRestored(false);
      clearQuestionDraft(lessonId);
      setFilter('all');
      setHighlightId(data.question.id);
    } catch (err) {
      if (isLoginExpired(err)) {
        saveQuestionDraft(lessonId, title, content);
        setLoginExpired(true);
      } else {
        setFormError(errorMessage(err, '질문을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const startAnswer = (question) => {
    if (answerDirty && !window.confirm('작성 중인 답변을 지우고 다른 질문에 답변할까요?')) return;
    setAnsweringId(question.id);
    setAnswerDraft(question.answerContent ?? '');
    setAnswerError('');
  };

  const cancelAnswer = () => {
    if (answerDirty && !window.confirm('작성 중인 답변을 지울까요?')) return;
    setAnsweringId(null);
    setAnswerDraft('');
    setAnswerError('');
  };

  const submitAnswer = async (event) => {
    event.preventDefault();
    const text = answerDraft.trim();
    if (!text) {
      setAnswerError('답변 내용을 입력해 주세요.');
      return;
    }
    setAnswerSaving(true);
    setAnswerError('');
    try {
      const { data } = await client.put(
        `/admin/questions/${answeringId}/answer`,
        { answerContent: text },
        { skipAuthRedirect: true }
      );
      setQuestions((prev) => prev.map((q) => (q.id === data.question.id ? data.question : q)));
      setAnsweringId(null);
      setAnswerDraft('');
    } catch (err) {
      setAnswerError(
        isLoginExpired(err)
          ? '로그인이 만료되어 답변을 저장하지 못했어요. 작성한 답변을 복사해 둔 뒤 다시 로그인해 주세요.'
          : errorMessage(err, '답변을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
      );
    } finally {
      setAnswerSaving(false);
    }
  };

  const renderAnswerForm = (question) => {
    const answered = isAnswered(question);
    const fieldId = `${formId}-answer-${question.id}`;
    return (
      <form className={styles.answerForm} onSubmit={submitAnswer} noValidate>
        <div className={styles.fieldHead}>
          <label htmlFor={fieldId}>{answered ? '답변 수정' : '답변 작성'}</label>
          <Counter length={answerDraft.length} max={MAX_TEXT} />
        </div>
        <textarea
          id={fieldId}
          className={styles.textarea}
          rows={4}
          value={answerDraft}
          maxLength={MAX_TEXT}
          onChange={(e) => setAnswerDraft(e.target.value)}
          placeholder="수강생에게 보낼 답변을 적어 주세요."
          autoFocus
        />
        {answerError && (
          <p className={styles.formError} role="alert">
            {answerError}
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.ghostButton} onClick={cancelAnswer}>
            취소
          </button>
          <button type="submit" className={styles.primaryButton} disabled={answerSaving || !answerDraft.trim()}>
            {answerSaving ? '저장 중' : answered ? '수정 저장' : '답변 등록'}
          </button>
        </div>
      </form>
    );
  };

  const renderQuestion = (question) => {
    const answered = isAnswered(question);
    const expanded = expandedIds.has(question.id);
    const detailId = `${formId}-q-${question.id}`;
    const itemClass = question.id === highlightId ? `${styles.item} ${styles.itemNew}` : styles.item;

    return (
      <li key={question.id} className={itemClass}>
        <button
          type="button"
          className={styles.itemToggle}
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={() => toggleExpanded(question.id)}
        >
          <span className={styles.badges}>
            <span className={answered ? styles.badgeAnswered : styles.badgeWaiting}>
              {answered ? '답변 완료' : '답변 대기'}
            </span>
            {question.isMine && <span className={styles.badgeMine}>내 질문</span>}
          </span>
          <span className={styles.itemTitle}>{question.title}</span>
          {!expanded && <span className={styles.snippet}>{question.content}</span>}
          <span className={styles.meta}>
            <span>{question.userName}</span>
            <span>{formatDateTime(question.createdAt)}</span>
          </span>
        </button>

        {expanded && (
          <div id={detailId} className={styles.detail}>
            <p className={styles.content}>
              <TimestampText text={question.content} onSeek={onSeek} />
            </p>

            {answered ? (
              <div className={styles.answer}>
                <div className={styles.answerHead}>
                  <span>관리자 답변</span>
                  <span className={styles.answerDate}>{formatDateTime(question.answeredAt)}</span>
                </div>
                <p className={styles.answerText}>
                  <TimestampText text={question.answerContent} onSeek={onSeek} />
                </p>
              </div>
            ) : (
              <p className={styles.answerPending}>아직 답변이 없어요.</p>
            )}

            {isAdmin &&
              (answeringId === question.id ? (
                renderAnswerForm(question)
              ) : (
                <button type="button" className={styles.answerButton} onClick={() => startAnswer(question)}>
                  {answered ? '답변 수정' : '답변 작성'}
                </button>
              ))}
          </div>
        )}
      </li>
    );
  };

  const titleFieldId = `${formId}-title`;
  const contentFieldId = `${formId}-content`;

  return (
    <section className={styles.panel} aria-labelledby={`${formId}-heading`}>
      <header className={styles.head}>
        <div className={styles.headRow}>
          <h2 id={`${formId}-heading`} className={styles.heading}>
            질문과 답변
            <span className={styles.total}>{questions.length}</span>
          </h2>
          {!isAdmin && !composerOpen && (
            <button type="button" className={styles.askButton} onClick={() => setComposerOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              질문 작성하기
            </button>
          )}
        </div>

        <div className={styles.filters}>
          <div className={styles.segmented} role="group" aria-label="답변 상태로 보기">
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={styles.segment}
                aria-pressed={filter === item.value}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className={styles.segmentCount}>{counts[item.value]}</span>
              </button>
            ))}
          </div>
          {!isAdmin && (
            <label className={styles.mineToggle}>
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              내 질문만
            </label>
          )}
        </div>
      </header>

      <div className={styles.body}>
        {composerOpen && (
          <form className={styles.composer} onSubmit={handleSubmit} noValidate>
            <div className={styles.field}>
              <div className={styles.fieldHead}>
                <label htmlFor={titleFieldId}>제목</label>
                <Counter length={title.length} max={MAX_TITLE} />
              </div>
              <input
                id={titleFieldId}
                ref={titleRef}
                className={styles.input}
                value={title}
                maxLength={MAX_TITLE}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="무엇이 궁금한가요?"
              />
            </div>

            <div className={styles.field}>
              <div className={styles.fieldHead}>
                <label htmlFor={contentFieldId}>내용</label>
                <Counter length={content.length} max={MAX_TEXT} />
              </div>
              <textarea
                id={contentFieldId}
                ref={contentRef}
                className={styles.textarea}
                rows={5}
                value={content}
                maxLength={MAX_TEXT}
                onChange={(e) => setContent(e.target.value)}
                placeholder="강의의 어느 부분이 궁금한지 적어 주세요."
              />
              <div className={styles.stampRow}>
                <button type="button" className={styles.stampInsert} onClick={insertTimestamp}>
                  <Clock size={14} aria-hidden="true" />
                  <span className={styles.stampInsertTime}>{formatTime(currentSec)}</span>
                  시점 넣기
                </button>
                <span className={styles.hint}>넣은 시점을 누르면 영상이 그 장면으로 이동해요.</span>
              </div>
            </div>

            {formError && (
              <p className={styles.formError} role="alert">
                {formError}
              </p>
            )}

            {loginExpired ? (
              <div className={styles.expiredBox} role="alert">
                <p className={styles.expiredText}>
                  로그인이 만료되어 질문을 등록하지 못했어요. 작성한 내용은 이 브라우저 탭에 임시로 보관해 두었어요.
                  다시 로그인한 뒤 이 강의로 돌아오면 이어서 등록할 수 있어요.
                </p>
                <button type="button" className={styles.expiredButton} onClick={goToLogin}>
                  다시 로그인하기
                </button>
              </div>
            ) : (
              draftRestored && (
                <p className={styles.restoredText} role="status">
                  로그인이 만료되기 전에 작성하던 질문을 불러왔어요.
                </p>
              )
            )}

            <div className={styles.actions}>
              <button type="button" className={styles.ghostButton} onClick={closeComposer}>
                취소
              </button>
              <button
                type="submit"
                className={styles.primaryButton}
                disabled={submitting || !title.trim() || !content.trim()}
              >
                {submitting ? '등록 중' : '질문 등록'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className={styles.state}>질문을 불러오는 중이에요.</p>
        ) : loadError ? (
          <div className={styles.state}>
            <p className={styles.stateError}>{loadError}</p>
            <button type="button" className={styles.ghostButton} onClick={() => setReloadKey((k) => k + 1)}>
              다시 불러오기
            </button>
          </div>
        ) : visible.length === 0 ? (
          <p className={styles.state}>{emptyText(filter, onlyMine, isAdmin, questions.length)}</p>
        ) : (
          <ul className={styles.list}>{visible.map(renderQuestion)}</ul>
        )}
      </div>
    </section>
  );
}
