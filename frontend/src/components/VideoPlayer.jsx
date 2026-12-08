import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import videojs from 'video.js';
import koLanguage from 'video.js/dist/lang/ko.json';
import 'video.js/dist/video-js.css';
import { RotateCcw } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatTime } from '../utils/time';
import styles from './VideoPlayer.module.css';

videojs.addLanguage('ko', koLanguage);

const SAVE_INTERVAL_MS = 5000; // 재생 중 진도 주기 저장 (명세 6.3)
const COMPLETE_RATIO = 0.9; // 90% 이상 보면 완료 처리
const RESUME_MIN_REMAINING_SEC = 5; // 남은 시간이 이보다 짧으면 처음부터 재생
const SEEK_STEP_SEC = 5;
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
const RATE_STORAGE_KEY = 'lms.playbackRate';
const RESUME_NOTICE_MS = 7000;

function readSavedRate() {
  try {
    const rate = Number(window.localStorage.getItem(RATE_STORAGE_KEY));
    return PLAYBACK_RATES.includes(rate) ? rate : 1;
  } catch {
    return 1;
  }
}

function writeSavedRate(rate) {
  try {
    if (PLAYBACK_RATES.includes(rate)) window.localStorage.setItem(RATE_STORAGE_KEY, String(rate));
  } catch {
    // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 기억하지 않음
  }
}

function isEditable(el) {
  return el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

function isInteractive(el) {
  return el instanceof Element && !!el.closest('button, a[href], summary, [role="button"], [role="slider"], [role="menuitem"]');
}

/**
 * [C] Video.js 8 플레이어 + 시청 진도 저장/복원
 * WatchPage에서 key={lessonId}로 렌더링하므로 영상마다 새로 마운트됨 (명세 6.3, 9.4)
 */
export default function VideoPlayer({
  ref,
  lessonId,
  src,
  lastPositionSec = 0,
  isCompleted = false,
  autoPlay = false,
  onPlay,
  onEnded,
  onCompletedChange,
  children,
}) {
  const mountRef = useRef(null);
  const playerRef = useRef(null);
  const callbacksRef = useRef({});
  const [resumeFrom, setResumeFrom] = useState(null);
  const { registerBeforeLogout } = useAuth();

  useEffect(() => {
    callbacksRef.current = { onPlay, onEnded, onCompletedChange };
  });

  useImperativeHandle(
    ref,
    () => ({
      getCurrentTime() {
        const player = playerRef.current;
        return player && !player.isDisposed() ? player.currentTime() || 0 : 0;
      },
      seekTo(sec) {
        const player = playerRef.current;
        if (!player || player.isDisposed()) return;
        const duration = player.duration();
        const target = Number.isFinite(duration) && duration > 0 ? Math.min(sec, Math.max(0, duration - 1)) : sec;
        player.currentTime(Math.max(0, target));
        player.play()?.catch(() => {});
      },
      replay() {
        const player = playerRef.current;
        if (!player || player.isDisposed()) return;
        player.currentTime(0);
        player.play()?.catch(() => {});
      },
      exitFullscreen() {
        const player = playerRef.current;
        if (player && !player.isDisposed() && player.isFullscreen()) player.exitFullscreen();
      },
    }),
    []
  );

  // 마운트 시 한 번만 플레이어 생성 (lessonId가 바뀌면 key로 컴포넌트 자체가 새로 마운트됨)
  useEffect(() => {
    if (playerRef.current) return undefined;

    const videoEl = document.createElement('video-js');
    videoEl.classList.add('vjs-big-play-centered');
    mountRef.current.appendChild(videoEl);

    const initialRate = readSavedRate();
    const player = videojs(videoEl, {
      controls: true,
      preload: 'auto',
      fill: true,
      language: 'ko',
      playbackRates: PLAYBACK_RATES,
      sources: [{ src, type: 'video/mp4' }],
    });
    playerRef.current = player;

    // 이전 위치 복원이 끝나기 전에는 어떤 저장도 하지 않음
    // (StrictMode의 마운트 직후 cleanup이 저장 위치를 0초로 덮어쓰는 문제 방지)
    let restored = false;
    let completed = isCompleted;
    let lastSentKey = null;
    let pending = null;

    const markCompleted = () => {
      if (completed) return;
      completed = true;
      callbacksRef.current.onCompletedChange?.(true);
    };

    const snapshot = () => {
      if (!restored || player.isDisposed()) return null;
      const duration = player.duration();
      const current = player.currentTime() || 0;
      if (Number.isFinite(duration) && duration > 0 && current / duration >= COMPLETE_RATIO) markCompleted();
      return { positionSec: Math.floor(current), isCompleted: completed };
    };

    const save = ({ keepalive = false } = {}) => {
      const payload = snapshot();
      if (!payload) return pending ?? Promise.resolve();
      const key = `${payload.positionSec}:${payload.isCompleted}`;
      if (key === lastSentKey) return pending ?? Promise.resolve();
      lastSentKey = key;

      if (keepalive) {
        // 페이지 이탈·라우트 이동 중에도 요청이 끝까지 가도록 keepalive fetch (Content-Type 필수, 명세 9.4)
        fetch(`/api/progress/${lessonId}`, {
          method: 'PUT',
          keepalive: true,
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {});
        return Promise.resolve();
      }

      // 로그아웃 이후의 401은 로그인 페이지 이동 없이 무시
      pending = client.put(`/progress/${lessonId}`, payload, { skipAuthRedirect: true }).catch(() => {
        if (lastSentKey === key) lastSentKey = null; // 다음 주기에 다시 시도
      });
      return pending;
    };

    player.one('loadedmetadata', () => {
      const duration = player.duration();
      // 남은 시간이 5초 미만이면(끝까지 본 직후 등) 열자마자 끝나지 않게 0초부터.
      // 완료한 영상도 다시 보다가 중간에 나갔다면 그 위치부터 이어서 재생 (명세 6.3)
      const canResume =
        lastPositionSec > 0 &&
        Number.isFinite(duration) &&
        duration - lastPositionSec >= RESUME_MIN_REMAINING_SEC;
      if (canResume) {
        player.currentTime(lastPositionSec);
        setResumeFrom(lastPositionSec);
      }
      player.playbackRate(initialRate);
      player.on('ratechange', () => writeSavedRate(player.playbackRate()));
      restored = true;
      if (autoPlay) player.play()?.catch(() => {});
    });

    player.on('timeupdate', () => {
      if (!restored) return;
      const duration = player.duration();
      if (Number.isFinite(duration) && duration > 0 && player.currentTime() / duration >= COMPLETE_RATIO) markCompleted();
    });
    player.on('play', () => callbacksRef.current.onPlay?.());
    player.on('pause', () => {
      save();
    });
    player.on('ended', () => {
      markCompleted();
      save();
      callbacksRef.current.onEnded?.();
    });

    const timer = window.setInterval(() => {
      if (!player.paused()) save();
    }, SAVE_INTERVAL_MS);

    const handlePageHide = () => save({ keepalive: true });
    window.addEventListener('pagehide', handlePageHide);

    // 로그아웃 시 세션이 파기되기 전에 현재 위치 저장을 끝냄 (명세 6.3)
    const unregisterBeforeLogout = registerBeforeLogout(async () => {
      if (!player.isDisposed()) player.pause();
      await save();
    });

    // 단축키: Space/K 재생·정지, ←/→ 5초 이동, F 전체화면, M 음소거
    // event.code를 써서 한글 입력 상태에서도 동작
    const handleKeyDown = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || player.isDisposed()) return;
      const target = event.target;
      if (isEditable(target)) return;
      const insidePlayer = target instanceof Node && player.el().contains(target);

      switch (event.code) {
        case 'Space':
        case 'KeyK':
          if (event.code === 'Space' && !insidePlayer && isInteractive(target)) return;
          event.preventDefault();
          if (player.paused()) player.play()?.catch(() => {});
          else player.pause();
          break;
        case 'ArrowLeft':
        case 'ArrowRight': {
          event.preventDefault();
          const duration = player.duration();
          const step = event.code === 'ArrowLeft' ? -SEEK_STEP_SEC : SEEK_STEP_SEC;
          let next = (player.currentTime() || 0) + step;
          if (Number.isFinite(duration)) next = Math.min(next, duration);
          player.currentTime(Math.max(0, next));
          player.userActive(true);
          break;
        }
        case 'KeyF':
          event.preventDefault();
          if (player.isFullscreen()) player.exitFullscreen();
          else player.requestFullscreen();
          break;
        case 'KeyM':
          event.preventDefault();
          player.muted(!player.muted());
          break;
        default:
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('keydown', handleKeyDown);
      unregisterBeforeLogout();
      // React 안의 페이지 이동은 pagehide가 없으므로 언마운트 시점에 저장 (복원 전이면 건너뜀)
      save({ keepalive: true });
      player.dispose();
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 영상마다 key로 새로 마운트하므로 마운트 시 값만 사용
  }, []);

  useEffect(() => {
    if (resumeFrom === null) return undefined;
    const timer = window.setTimeout(() => setResumeFrom(null), RESUME_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [resumeFrom]);

  const restartFromBeginning = () => {
    setResumeFrom(null);
    const player = playerRef.current;
    if (!player || player.isDisposed()) return;
    player.currentTime(0);
    player.play()?.catch(() => {});
  };

  return (
    <div className={styles.playerBox}>
      <div ref={mountRef} className={styles.mount} />
      {resumeFrom !== null && (
        <div className={styles.resumeNotice} role="status">
          <RotateCcw size={16} aria-hidden="true" />
          <span>
            지난번에 본 <strong>{formatTime(resumeFrom)}</strong>부터 이어서 재생해요
          </span>
          <button type="button" onClick={restartFromBeginning}>
            처음부터 보기
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
