import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { PlatformProvider } from './context/PlatformContext';
import { DemoEnquiryProvider } from './context/DemoEnquiryContext';
import { VendorWorkspaceProvider } from './context/VendorWorkspaceContext';
import { ToastProvider } from './components/Toast';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const RestaurantsPage = lazy(() => import('./pages/RestaurantsPage'));
const OffersPage = lazy(() => import('./pages/OffersPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const PublicQrMenuPage = lazy(() => import('./pages/PublicQrMenuPage'));
const AdminOverviewPage = lazy(() => import('./pages/AdminOverviewPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const AdminRolesPage = lazy(() => import('./pages/AdminRolesPage'));
const AdminOffersPage = lazy(() => import('./pages/AdminOffersPage'));
const AdminSettingsPage = lazy(() => import('./pages/AdminSettingsPage'));
const AdminSaasPage = lazy(() => import('./pages/AdminSaasPage'));
const VendorOverviewPage = lazy(() => import('./pages/vendor/VendorOverviewPage'));
const VendorOrdersPage = lazy(() => import('./pages/vendor/VendorOrdersPage'));
const VendorPosPage = lazy(() => import('./pages/vendor/VendorPosPage'));
const VendorMenuPage = lazy(() => import('./pages/vendor/VendorMenuPage'));
const VendorQrTablesPage = lazy(() => import('./pages/vendor/VendorQrTablesPage'));
const VendorCrmPage = lazy(() => import('./pages/vendor/VendorCrmPage'));
const VendorCampaignsPage = lazy(() => import('./pages/vendor/VendorCampaignsPage'));
const VendorOffersPage = lazy(() => import('./pages/vendor/VendorOffersPage'));
const VendorReviewsPage = lazy(() => import('./pages/vendor/VendorReviewsPage'));
const VendorAnalyticsPage = lazy(() => import('./pages/vendor/VendorAnalyticsPage'));
const VendorUsersPage = lazy(() => import('./pages/vendor/VendorUsersPage'));
const VendorSettingsPage = lazy(() => import('./pages/vendor/VendorSettingsPage'));
const VendorSubscriptionPage = lazy(() => import('./pages/vendor/VendorSubscriptionPage'));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
        <p className="text-xs font-medium text-slate-500">Loading…</p>
      </div>
    </div>
  );
}

function VendorRoutes() {
  return (
    <VendorWorkspaceProvider>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="dashboard" element={<VendorOverviewPage />} />
          <Route path="orders" element={<VendorOrdersPage />} />
          <Route path="pos" element={<VendorPosPage />} />
          <Route path="menu" element={<VendorMenuPage />} />
          <Route path="qr-tables" element={<VendorQrTablesPage />} />
          <Route path="crm" element={<VendorCrmPage />} />
          <Route path="campaigns" element={<VendorCampaignsPage />} />
          <Route path="offers" element={<VendorOffersPage />} />
          <Route path="reviews" element={<VendorReviewsPage />} />
          <Route path="analytics" element={<VendorAnalyticsPage />} />
          <Route path="users" element={<VendorUsersPage />} />
          <Route path="settings" element={<VendorSettingsPage />} />
          <Route path="subscription" element={<VendorSubscriptionPage />} />
          <Route path="*" element={<Navigate to="/vendor/dashboard" replace />} />
        </Routes>
      </Suspense>
    </VendorWorkspaceProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <PlatformProvider>
        <DemoEnquiryProvider>
        <ToastProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/restaurants" element={<RestaurantsPage />} />
            <Route path="/offers" element={<OffersPage />} />
            <Route path="/about" element={<AboutPage />} />

            {/* Unified sign-in — role is resolved server-side after auth */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/vendor/login" element={<LoginPage />} />
            <Route path="/admin/login" element={<LoginPage />} />

            {/* Super Admin Console */}
            <Route path="/admin/dashboard" element={<AdminOverviewPage />} />
            <Route path="/admin/overview" element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="/admin/vendors" element={<AdminDashboardPage />} />
            <Route path="/admin/offers" element={<AdminOffersPage />} />
            <Route path="/admin/roles-permissions" element={<AdminRolesPage />} />
            <Route path="/admin/settings" element={<AdminSettingsPage />} />
            <Route path="/admin/saas" element={<AdminSaasPage />} />

            {/* Isolated Vendor Console */}
            <Route path="/vendor/*" element={<VendorRoutes />} />

            {/* Public Customer QR Digital Menu & Live Order Tracker */}
            <Route path="/r/:vendorSlug" element={<PublicQrMenuPage />} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
        </ToastProvider>
        </DemoEnquiryProvider>
      </PlatformProvider>
    </AuthProvider>
  );
}
