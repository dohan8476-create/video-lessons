import { useEffect } from 'react';

// [C] 작성 중인 내용이 있을 때 페이지 이탈 경고
// - 새로고침·탭 닫기·외부 이동: beforeunload (브라우저 기본 확인창)
// - 앱 안의 링크 이동(헤더 메뉴, 강좌로, 다음 강의 등): 캡처 단계에서 <a> 클릭을 가로채 confirm
//   App이 BrowserRouter라 react-router의 useBlocker를 쓸 수 없어서 이 방식으로 처리함
export default function useLeaveGuard(active, message) {
  useEffect(() => {
    if (!active) return undefined;

    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };

    const handleClick = (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor || anchor.hasAttribute('download')) return;
      if (anchor.target && anchor.target !== '_self') return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return; // 외부 이동은 beforeunload가 처리
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('click', handleClick, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('click', handleClick, true);
    };
  }, [active, message]);
}
