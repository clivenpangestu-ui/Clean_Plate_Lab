import React from "react";
import { CplProvider } from "./context/CplContext";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import { KitchenBreakNotice } from "./components/KitchenBreakNotice";
import { WhatsAppFloatingCta } from "./components/WhatsAppFloatingCta";
import { ChristmasWelcome } from "./components/ChristmasWelcome";
import { campaignActive, christmas } from "./lib/christmas";
import HomePage from "./pages/HomePage";
import { SectionErrorBoundary } from "./components/SectionErrorBoundary";
import { analytics, trackEvent } from "./lib/analytics";
import { useCpl } from "./hooks/useCpl";

const AdminPage = React.lazy(() => import("./pages/AdminPage"));
const OrderModal = React.lazy(() =>
  import("./components/OrderModal").then((module) => ({ default: module.OrderModal })),
);

function AdminLoadingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FEFDF9] text-[#1E1E1E]">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#1E1E1E] border-t-transparent" />
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#6B7860]">
          Memuat Admin Panel...
        </span>
      </div>
    </div>
  );
}

function HashScrollHandler() {
  const { hasSelectedLanguage } = useCpl();

  React.useEffect(() => {
    if (!hasSelectedLanguage) return undefined;

    let animationFrame;

    const scrollToHash = () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);

      animationFrame = window.requestAnimationFrame(() => {
        const hash = window.location.hash.slice(1);
        if (!hash || hash === "admin" || hash === "order-form") return;

        let targetId = hash;
        try {
          targetId = decodeURIComponent(hash);
        } catch {
          // Keep the original hash when it contains malformed URL encoding.
        }

        document.getElementById(targetId)?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    };

    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);

    return () => {
      window.removeEventListener("hashchange", scrollToHash);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [hasSelectedLanguage]);

  return null;
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error("Clean Plate Lab application error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="grid min-h-screen place-items-center bg-[#FEFDF9] p-6 text-center">
          <div className="max-w-lg border-2 border-[#1E1E1E] bg-white p-8 shadow-[6px_6px_0_#1E1E1E]">
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#6B7860]">
              System notice
            </p>
            <h1 className="mt-4 font-display text-3xl font-extrabold uppercase">
              This page could not be displayed.
            </h1>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-7 min-h-12 bg-[#1E1E1E] px-6 text-xs font-bold uppercase tracking-wider text-white"
            >
              Reload page
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [holidayActive, setHolidayActive] = React.useState(campaignActive);
  const syncCampaign = React.useCallback(() => setHolidayActive(campaignActive()), []);
  React.useEffect(() => {
    if (!christmas.startDate && !christmas.endDate) return;
    let timer;
    const sync = () => {
      clearTimeout(timer);
      syncCampaign();
      const now = Date.now();
      const next = [
        christmas.startDate ? Date.parse(christmas.startDate + "T00:00:00+08:00") : 0,
        christmas.endDate ? Date.parse(christmas.endDate + "T23:59:59.999+08:00") + 1 : 0,
      ].find(boundary => boundary > now);
      if (next) timer = window.setTimeout(sync, Math.min(next - now, 2147483647));
    };
    sync();
    window.addEventListener("focus", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", sync);
    };
  }, [syncCampaign]);
  const [orderModalOpen, setOrderModalOpen] = React.useState(
    () => window.location.hash === "#order-form",
  );
  const [orderModalLoaded, setOrderModalLoaded] = React.useState(
    () => window.location.hash === "#order-form",
  );
  const [initialProteinTier, setInitialProteinTier] = React.useState(40);
  const [initialMealsPerDay, setInitialMealsPerDay] = React.useState(1);
  const [hasExplicitOrderDefaults, setHasExplicitOrderDefaults] = React.useState(false);
  const orderOpenedFromPage = React.useRef(false);

  const [isAdminPage, setIsAdminPage] = React.useState(() => {
    return (
      window.location.hash === "#admin" ||
      window.location.pathname.startsWith("/admin")
    );
  });

  React.useEffect(() => {
    const handleRouteChange = () => {
      const isAdmin =
        window.location.hash === "#admin" ||
        window.location.pathname.startsWith("/admin");
      setIsAdminPage(isAdmin);
      setOrderModalOpen(window.location.hash === "#order-form");
      if (window.location.hash === "#order-form") setOrderModalLoaded(true);
      if (window.location.hash !== "#order-form") orderOpenedFromPage.current = false;
    };

    handleRouteChange();
    window.addEventListener("hashchange", handleRouteChange);
    window.addEventListener("popstate", handleRouteChange);
    return () => {
      window.removeEventListener("hashchange", handleRouteChange);
      window.removeEventListener("popstate", handleRouteChange);
    };
  }, []);

  React.useEffect(() => {
    trackEvent("page_view", { page_path: isAdminPage ? "/admin" : "/" });
  }, [isAdminPage]);

  const handleBuild = (source, proteinTier, mealsPerDay = 1) => {
    analytics.builderOpened(source);
    setOrderModalLoaded(true);
    if (proteinTier) setInitialProteinTier(proteinTier);
    setInitialMealsPerDay(mealsPerDay);
    setHasExplicitOrderDefaults(Boolean(proteinTier));
    window.dispatchEvent(new Event("cpl:closeMobileMenu"));
    if (window.location.hash !== "#order-form") {
      orderOpenedFromPage.current = true;
      window.history.pushState(null, "", "#order-form");
    }
    setOrderModalOpen(true);
  };

  const handleCloseOrder = () => {
    setOrderModalOpen(false);

    if (window.location.hash !== "#order-form") return;

    if (orderOpenedFromPage.current) {
      orderOpenedFromPage.current = false;
      window.history.back();
      return;
    }

    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  };

  return (
    <ErrorBoundary>
      <CplProvider>
        <HashScrollHandler />
        {isAdminPage ? (
          <SectionErrorBoundary sectionName="Admin Panel">
            <React.Suspense fallback={<AdminLoadingFallback />}>
              <AdminPage />
            </React.Suspense>
          </SectionErrorBoundary>
        ) : (
          <div className="min-h-screen bg-[var(--cpl-cream)] text-[var(--cpl-dark)]">
            {holidayActive && <ChristmasWelcome ordering={orderModalOpen} onOrder={() => handleBuild("season_of_giving")} />}
            <KitchenBreakNotice enabled={!orderModalOpen} onOrder={() => handleBuild("kitchen_break")} />
            <Navbar onOpenOrder={() => handleBuild("navigation")} hidden={orderModalOpen} />
            <main id="main-content" tabIndex="-1" className="outline-none">
              <HomePage onBuild={handleBuild} holidayActive={holidayActive} />
            </main>
            <Footer />
            <WhatsAppFloatingCta hidden={orderModalOpen} />
            {orderModalLoaded && (
              <SectionErrorBoundary sectionName="Formulir Pemesanan">
                <React.Suspense fallback={null}>
                  <OrderModal
                    holidayActive={holidayActive}
                    refreshCampaign={syncCampaign}
                    isOpen={orderModalOpen}
                    onClose={handleCloseOrder}
                    initialProteinTier={initialProteinTier}
                    initialMealsPerDay={initialMealsPerDay}
                    hasExplicitInitialValues={hasExplicitOrderDefaults}
                  />
                </React.Suspense>
              </SectionErrorBoundary>
            )}
          </div>
        )}
      </CplProvider>
    </ErrorBoundary>
  );
}
