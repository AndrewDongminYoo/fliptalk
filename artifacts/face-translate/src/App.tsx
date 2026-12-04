import { type ReactNode, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import ConversationPage from '@/pages/conversation';
import HistoryPage from '@/pages/history';
import HistoryDetailPage from '@/pages/history-detail';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();

function Router() {
  const [location] = useLocation();
  useEffect(() => {
    const isHome = location === '/';
    const isHistory = /^\/history(?:\/[^/]+)?\/?$/.test(location);
    document.title = isHome
      ? '마주보기 번역 | 한 기기로 나누는 대면 실시간 번역'
      : isHistory
        ? '비공개 대화 기록 | 마주보기 번역'
        : '페이지를 찾을 수 없습니다 | 마주보기 번역';
    document
      .querySelector('meta[name="robots"]')
      ?.setAttribute('content', isHome ? 'index, follow' : 'noindex, nofollow');
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        'content',
        isHome
          ? '스마트폰이나 태블릿 한 대로 마주 앉아 대화하세요. 마주보기 번역은 위아래로 나뉜 화면에서 입력한 문장을 실시간으로 번역하고, 말하는 사람이 확인한 메시지만 상대방과 대화 기록에 전달합니다.'
          : isHistory
            ? '이 브라우저의 기기 세션에 연결된 비공개 대화 기록입니다.'
            : '요청한 페이지를 찾을 수 없습니다.',
      );
    const guide = document.getElementById('public-product');
    if (guide) guide.hidden = !isHome;
    let canonical = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (isHome) {
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.append(canonical);
      }
      canonical.href = 'https://flip-talk-translator.replit.app/';
    } else {
      canonical?.remove();
    }
  }, [location]);
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={ConversationPage} />
        <Route path="/history" component={HistoryPage} />
        <Route path="/history/:id" component={HistoryDetailPage} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
