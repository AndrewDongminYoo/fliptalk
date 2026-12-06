import { type ReactNode, useEffect } from 'react';
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  getGetAuthSessionQueryKey,
  getGetTranslationStatusQueryOptions,
  getListLanguagesQueryOptions,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import ConversationPage from '@/pages/conversation';
import HistoryPage from '@/pages/history';
import HistoryDetailPage from '@/pages/history-detail';
import AccountPage from '@/pages/account';
import {
  AuthProvider,
  isSessionExpiredError,
  noteSessionExpired,
} from '@/lib/auth';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

// A 401 `session_expired` from any account-data request means our identity
// changed under us; re-check the session so AuthProvider can reset state.
const onApiError = (err: unknown) => {
  if (!isSessionExpiredError(err)) return;
  noteSessionExpired();
  void queryClient.invalidateQueries({
    queryKey: getGetAuthSessionQueryKey(),
  });
};
const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // An expired session will not fix itself by retrying.
      retry: (count, err) => !isSessionExpiredError(err) && count < 3,
    },
  },
  queryCache: new QueryCache({ onError: onApiError }),
  mutationCache: new MutationCache({ onError: onApiError }),
});

// The language list and translation status are the same for every visitor.
// Start them now, alongside the session lookup, instead of after it: the
// conversation screen needs both, and each extra round trip to the published
// site costs 0.3-1.4 s (GitHub #3).
// They don't change while the page is open, so pages reuse the prefetched
// answer instead of asking again on mount.
const languagesQuery = getListLanguagesQueryOptions();
const statusQuery = getGetTranslationStatusQueryOptions();
queryClient.setQueryDefaults(languagesQuery.queryKey, { staleTime: Infinity });
queryClient.setQueryDefaults(statusQuery.queryKey, { staleTime: Infinity });
void queryClient.prefetchQuery(languagesQuery);
void queryClient.prefetchQuery(statusQuery);

const PRIVATE_META = {
  history: {
    title: '비공개 대화 기록 | 마주보기 번역',
    description:
      '로그인한 Google 계정 또는 이 브라우저의 게스트 기록에 연결된 비공개 대화 기록입니다.',
  },
  account: {
    title: '계정 | 마주보기 번역',
    description:
      'Google 계정 로그인 상태와 이 브라우저의 게스트 기록을 관리하는 비공개 페이지입니다.',
  },
};

const HOME_TITLE = '마주보기 번역 | 뜻을 확인하고 보내는 대면 번역';
const HOME_DESCRIPTION =
  '스마트폰이나 태블릿 한 대로 마주 앉아 대화하세요. 문장을 입력하거나 말한 뒤 내 언어로 다시 번역된 뜻을 확인하고, 보내기를 누른 메시지만 상대방 화면과 대화 기록에 전달합니다.';
const HOME_URL = 'https://flip-talk.donminzzi.kr/';

function Router() {
  const [location] = useLocation();
  useEffect(() => {
    const isHome = location === '/';
    const isHistory = /^\/history(?:\/[^/]+)?\/?$/.test(location);
    const isAccount = /^\/account\/?$/.test(location);
    const privateMeta = isHistory
      ? PRIVATE_META.history
      : isAccount
        ? PRIVATE_META.account
        : null;
    document.title = isHome
      ? HOME_TITLE
      : (privateMeta?.title ?? '페이지를 찾을 수 없습니다 | 마주보기 번역');
    document
      .querySelector('meta[name="robots"]')
      ?.setAttribute('content', isHome ? 'index, follow' : 'noindex, nofollow');
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        'content',
        isHome
          ? HOME_DESCRIPTION
          : (privateMeta?.description ?? '요청한 페이지를 찾을 수 없습니다.'),
      );
    // Private server-rendered routes omit social/schema tags entirely.
    // Recreate them on return home, and remove them on private navigation.
    document
      .querySelectorAll(
        'meta[property^="og:"], meta[name^="twitter:"], script[type="application/ld+json"]',
      )
      .forEach((el) => el.remove());
    if (isHome) {
      const social = {
        'og:title': HOME_TITLE,
        'og:description': HOME_DESCRIPTION,
        'og:type': 'website',
        'og:site_name': '마주보기 번역',
        'og:locale': 'ko_KR',
        'og:url': HOME_URL,
        'og:image': `${HOME_URL}share-card.png`,
        'og:image:type': 'image/png',
        'og:image:width': '1200',
        'og:image:height': '630',
        'og:image:alt':
          '마주보기 번역 — 한 기기의 위아래 화면으로 한국어와 영어를 나누는 대면 번역',
        'twitter:card': 'summary_large_image',
        'twitter:title': HOME_TITLE,
        'twitter:description': HOME_DESCRIPTION,
        'twitter:image': `${HOME_URL}share-card.png`,
        'twitter:image:alt':
          '마주보기 번역 — 한 기기의 위아래 화면으로 한국어와 영어를 나누는 대면 번역',
      };
      for (const [key, content] of Object.entries(social)) {
        const meta = document.createElement('meta');
        meta.setAttribute(key.startsWith('og:') ? 'property' : 'name', key);
        meta.content = content;
        document.head.append(meta);
      }
      const schema = document.createElement('script');
      schema.type = 'application/ld+json';
      schema.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: '마주보기 번역',
        url: HOME_URL,
        description:
          '한 기기의 위아래 분할 화면에서 내 언어로 다시 번역된 뜻을 확인한 뒤 보내기를 눌러 전달하는 대면 번역 서비스',
        inLanguage: 'ko',
        applicationCategory: 'CommunicationApplication',
        operatingSystem: 'Web',
      });
      document.head.append(schema);
    }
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
      canonical.href = 'https://flip-talk.donminzzi.kr/';
    } else {
      canonical?.remove();
    }
  }, [location]);
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <RoutedErrorBoundary>
      <AuthProvider>
        <Switch>
          <Route path="/" component={ConversationPage} />
          <Route path="/history" component={HistoryPage} />
          <Route path="/history/:id" component={HistoryDetailPage} />
          <Route path="/account" component={AccountPage} />
          <Route component={NotFound} />
        </Switch>
      </AuthProvider>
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
