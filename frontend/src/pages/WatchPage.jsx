import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, CircleCheck, RotateCcw, SkipForward, Star } from 'lucide-react';
import client from '../api/client';
import VideoPlayer from '../components/VideoPlayer';
import QnaPanel from '../components/QnaPanel';
import { useAuth } from '../context/AuthContext';
import styles from './WatchPage.module.css';

const AUTO_NEXT_SEC = 5;

// 영상이 끝났을 때 플레이어 위에 겹치는 카드 (다음 강의 자동 재생 / 마지막 강의 안내)
function EndCard({ nextLessonId, courseId, autoAdvance, onCancel, onReplay }) {
  const navigate = useNavigate();
  const [secondsLeft, setSecondsLeft] = useState(AUTO_NEXT_SEC);
  const goNext = useCallback(
    () => navigate(`/watch/${nextLessonId}`, { state: { autoplay: true } }),
    [navigate, nextLessonId]
  );

  useEffect(() => {
    if (!nextLessonId || !autoAdvance) return undefined;
    if (secondsLeft <= 0) {
      goNext();
      return undefined;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [nextLessonId, autoAdvance, secondsLeft, goNext]);

  if (!nextLessonId) {
    return (
      <div className={styles.endCard} role="dialog" aria-label="강의 종료">
        <p className={styles.endTitle}>이 강좌의 마지막 강의까지 다 봤어요</p>
        <div className={styles.endActions}>
          <Link to={`/courses/${courseId}`} className={styles.endPrimary}>
            강좌로 돌아가기
          </Link>
          <button type="button" className={styles.endGhost} onClick={onReplay}>
            <RotateCcw size={15} aria-hidden="true" />
            다시 보기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.endCard} role="dialog" aria-label="다음 강의">
      {autoAdvance ? (
        <>
          <div className={styles.countdown} aria-hidden="true">
            <svg viewBox="0 0 64 64" className={styles.countdownRing}>
              <circle cx="32" cy="32" r="28" className={styles.ringTrack} />
              <circle cx="32" cy="32" r="28" className={styles.ringProgress} />
            </svg>
            <span className={styles.countdownNumber}>{secondsLeft}</span>
          </div>
          <p className={styles.endTitle} role="status">
            {secondsLeft}초 뒤에 다음 강의를 재생해요
          </p>
        </>
      ) : (
        <p className={styles.endTitle}>작성 중인 글이 있어서 다음 강의로 자동으로 넘어가지 않아요</p>
      )}
      <div className={styles.endActions}>
        <button
          type="button"
          className={styles.endPrimary}
          onClick={() => {
            if (!autoAdvance && !window.confirm('작성 중인 내용이 있어요. 이동하면 내용이 사라져요. 이동할까요?')) return;
            goNext();
          }}
        >
          <SkipForward size={15} aria-hidden="true" />
          {autoAdvance ? '지금 재생' : '다음 강의 재생'}
        </button>
        <button type="button" className={styles.endGhost} onClick={onCancel}>
          {autoAdvance ? '취소' : '닫기'}
        </button>
      </div>
    </div>
  );
}

// 강의 정보를 받은 뒤의 시청 화면. WatchPage에서 key={lessonId}로 렌더링해 강의마다 상태를 새로 시작함
function WatchView({ data, autoPlay }) {
  const { lesson, lastPositionSec, isCompleted, nextLessonId } = data;
  const { user } = useAuth();
  const playerApiRef = useRef(null);
  const stageRef = useRef(null);
  const [completed, setCompleted] = useState(isCompleted);
  const [ended, setEnded] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);

  const getCurrentTime = useCallback(() => playerApiRef.current?.getCurrentTime() ?? 0, []);
  const handleSeek = useCallback((sec) => {
    setEnded(false);
    playerApiRef.current?.seekTo(sec);
    // 한 줄 배치(좁은 화면)에서는 플레이어가 화면 밖에 있을 수 있어 위로 스크롤
    if (window.matchMedia('(max-width: 1024px)').matches) {
      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleEnded = useCallback(() => {
    playerApiRef.current?.exitFullscreen(); // 전체화면에서는 종료 카드가 보이지 않음
    setEnded(true);
  }, []);
  const handlePlay = useCallback(() => setEnded(false), []);
  const handleCompleted = useCallback(() => setCompleted(true), []);
  const handleReplay = useCallback(() => {
    setEnded(false);
    playerApiRef.current?.replay();
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.stageColumn} ref={stageRef}>
        <div className={styles.topBar}>
          <Link to={`/courses/${lesson.courseId}`} className={styles.backLink}>
            <ChevronLeft size={18} aria-hidden="true" />
            강좌로
          </Link>
          <span className={styles.divider} aria-hidden="true" />
          <h1 className={styles.lessonTitle} title={lesson.title}>
            {lesson.title}
          </h1>
          {completed && (
            <span className={styles.completeChip}>
              <CircleCheck size={16} aria-hidden="true" />
              시청 완료
            </span>
          )}
          {user?.role !== 'ADMIN' && (
            <Link to={`/courses/${lesson.courseId}?tab=reviews`} className={styles.reviewLink}>
              <Star size={15} aria-hidden="true" />
              <span>수강평 작성하기</span>
            </Link>
          )}
        </div>

        <div className={styles.stage}>
          <div className={styles.stageInner}>
            <VideoPlayer
              key={lesson.id}
              ref={playerApiRef}
              lessonId={lesson.id}
              src={lesson.videoUrl}
              lastPositionSec={lastPositionSec}
              isCompleted={isCompleted}
              autoPlay={autoPlay}
              onPlay={handlePlay}
              onEnded={handleEnded}
              onCompletedChange={handleCompleted}
            >
              {ended && (
                <EndCard
                  nextLessonId={nextLessonId}
                  courseId={lesson.courseId}
                  autoAdvance={!hasDraft}
                  onCancel={() => setEnded(false)}
                  onReplay={handleReplay}
                />
              )}
            </VideoPlayer>
          </div>
        </div>

        <div className={styles.bottomBar}>
          <ul className={styles.shortcuts} aria-label="키보드 단축키">
            <li>
              <kbd>Space</kbd>재생/정지
            </li>
            <li>
              <kbd>←</kbd>
              <kbd>→</kbd>5초 이동
            </li>
            <li>
              <kbd>F</kbd>전체화면
            </li>
            <li>
              <kbd>M</kbd>음소거
            </li>
          </ul>
          {nextLessonId ? (
            <Link to={`/watch/${nextLessonId}`} state={{ autoplay: true }} className={styles.nextButton}>
              다음 강의
              <SkipForward size={16} aria-hidden="true" />
            </Link>
          ) : (
            <span className={styles.lastLesson}>이 강좌의 마지막 강의예요</span>
          )}
        </div>
      </div>

      <aside className={styles.qnaColumn}>
        <QnaPanel
          key={lesson.id}
          lessonId={lesson.id}
          getCurrentTime={getCurrentTime}
          onSeek={handleSeek}
          onDraftChange={setHasDraft}
        />
      </aside>
    </div>
  );
}

/**
 * [C] 강의보기 페이지: 좌측 Video.js 플레이어 + 우측 Q&A (명세 6.3)
 */
export default function WatchPage() {
  const { lessonId } = useParams();
  const location = useLocation();
  const [result, setResult] = useState({ lessonId: null, data: null, error: null });

  useEffect(() => {
    let active = true;
    client
      .get(`/lessons/${lessonId}/watch`)
      .then(({ data }) => {
        if (active) setResult({ lessonId, data, error: null });
      })
      .catch((err) => {
        if (!active) return;
        setResult({
          lessonId,
          data: null,
          error: err.response?.data?.error || '강의를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
          errorStatus: err.response?.status ?? null,
          // 미수강(403)·자료 세션(400)이면 백엔드가 강좌 ID를 함께 보내 줌
          errorCourseId: err.response?.data?.courseId ?? null,
        });
      });
    return () => {
      active = false;
    };
  }, [lessonId]);

  // 다른 강의로 이동한 직후에는 이전 강의 결과를 쓰지 않음
  const current = result.lessonId === lessonId ? result : null;

  if (!current) {
    return (
      <div className={styles.statePage}>
        <p className={styles.stateText}>강의를 불러오는 중이에요.</p>
      </div>
    );
  }

  if (current.error) {
    const courseId = current.errorCourseId;
    const notEnrolled = current.errorStatus === 403 && courseId;
    return (
      <div className={styles.statePage}>
        <p className={styles.stateText}>
          {notEnrolled ? '수강신청한 강좌의 강의만 볼 수 있어요.' : current.error}
        </p>
        {notEnrolled && (
          <p className={styles.stateSubText}>강좌 페이지에서 수강신청하면 바로 이어서 볼 수 있어요.</p>
        )}
        <div className={styles.stateActions}>
          {courseId ? (
            <>
              <Link to={`/courses/${courseId}`} className={styles.stateLink}>
                {notEnrolled ? '강좌 페이지에서 수강신청하기' : '강좌 페이지로 가기'}
              </Link>
              <Link to="/" className={styles.stateLinkGhost}>
                전체 강좌 보기
              </Link>
            </>
          ) : (
            <Link to="/" className={styles.stateLink}>
              전체 강좌 보기
            </Link>
          )}
        </div>
      </div>
    );
  }

  return <WatchView key={lessonId} data={current.data} autoPlay={location.state?.autoplay === true} />;
}
