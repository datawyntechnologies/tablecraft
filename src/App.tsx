import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { PlatformProvider } from './context/PlatformContext';
import { DemoEnquiryProvider } from './context/DemoEnquiryContext';
import { VendorWorkspaceProvider } from './context/VendorWorkspaceContext';
import { ToastProvider } from './components/Toast';
import LandingPage from './pages/LandingPage';
import RestaurantsPage from './pages/RestaurantsPage';
import OffersPage from './pages/OffersPage';
import AboutPage from './pages/AboutPage';
import LoginPage from './pages/LoginPage';
import PublicQrMenuPage from './pages/PublicQrMenuPage';
import AdminOverviewPage from './pages/AdminOverviewPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import AdminRolesPage from './pages/AdminRolesPage';
import AdminOffersPage from './pages/AdminOffersPage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import AdminSaasPage from './pages/AdminSaasPage';
import VendorOverviewPage from './pages/vendor/VendorOverviewPage';
import VendorOrdersPage from './pages/vendor/VendorOrdersPage';
import VendorPosPage from './pages/vendor/VendorPosPage';
import VendorMenuPage from './pages/vendor/VendorMenuPage';
import VendorQrTablesPage from './pages/vendor/VendorQrTablesPage';
import VendorCrmPage from './pages/vendor/VendorCrmPage';
import VendorCampaignsPage from './pages/vendor/VendorCampaignsPage';
import VendorOffersPage from './pages/vendor/VendorOffersPage';
import VendorReviewsPage from './pages/vendor/VendorReviewsPage';
import VendorAnalyticsPage from './pages/vendor/VendorAnalyticsPage';
import VendorUsersPage from './pages/vendor/VendorUsersPage';
import VendorSettingsPage from './pages/vendor/VendorSettingsPage';
import VendorSubscriptionPage from './pages/vendor/VendorSubscriptionPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

function VendorRoutes() {
  return (
    <VendorWorkspaceProvider>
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
        </BrowserRouter>
        </ToastProvider>
        </DemoEnquiryProvider>
      </PlatformProvider>
    </AuthProvider>
  );
}
