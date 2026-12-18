import { Suspense, lazy, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarCheck,
  Globe,
  Info,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  Menu,
  Phone,
  QrCode,
  Search,
  Tag,
  Twitter,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useDemoCtaEnabled, useDemoEnquiry } from '../context/DemoEnquiryContext';
import { usePlatform } from '../context/PlatformContext';

const QrScannerModal = lazy(() =>
  import('./QrScannerModal').then((m) => ({ default: m.QrScannerModal }))
);

interface PublicWebsiteNavbarProps {
  onSearchClick?: () => void;
}

export function PublicWebsiteNavbar({ onSearchClick }: PublicWebsiteNavbarProps) {
  const { platform, saasPublic } = usePlatform();
  const { openDemoEnquiry } = useDemoEnquiry();
  const demoNavEnabled = useDemoCtaEnabled('navbar');
  const demoCtaText = saasPublic?.landing.demoCtaText || 'Get Free Demo';
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const navItems = [
    { label: 'Home', to: '/' },
    { label: 'Restaurants', to: '/restaurants' },
    { label: 'Offers', to: '/offers' },
    { label: 'About', to: '/about' },
  ];

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const handleSearch = () => {
    setMobileMenuOpen(false);
    if (onSearchClick) {
      onSearchClick();
    } else {
      navigate('/restaurants?search=1');
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-[#141416] text-white border-b border-white/10 w-full">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8 min-w-0">
        <Link
          to="/"
          onClick={() => setMobileMenuOpen(false)}
          className="flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-xl font-bold tracking-tight text-white whitespace-nowrap min-w-0"
        >
          <BrandMark
            name={platform.companyName}
            logoUrl={platform.logoUrl}
            primaryColor={platform.primaryColor || '#F97316'}
            secondaryColor={platform.secondaryColor || '#EA580C'}
            size="sm"
          />
          <span className="truncate max-w-[155px] sm:max-w-none">{platform.companyName}</span>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-300"
        >
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  active
                    ? 'text-white border-b-2 border-[var(--tc-primary)]'
                    : 'hover:text-white border-b-2 border-transparent'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {/* <Link
            to="/admin/login"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 border-transparent"
          >
            Admin
          </Link> */}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setScannerOpen(true);
            }}
            aria-label="Scan Table QR"
            title="Scan Table QR"
            className="h-9 px-2.5 sm:px-3 rounded-full bg-white/10 hover:bg-white/15 text-stone-200 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
          >
            <QrCode className="w-4 h-4 text-[var(--tc-primary)]" />
            <span className="hidden sm:inline">Scan QR</span>
          </button>
          <button
            type="button"
            onClick={handleSearch}
            aria-label="Search restaurants"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 text-stone-200 flex items-center justify-center cursor-pointer transition-colors"
          >
            <Search className="w-4 h-4" />
          </button>
          {demoNavEnabled && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openDemoEnquiry({ source: 'navbar' });
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--tc-primary)] hover:brightness-110 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-all shadow-sm shadow-orange-500/25"
            >
              <CalendarCheck className="w-3.5 h-3.5" />
              {demoCtaText}
            </button>
          )}
          {/* <Link
            to="/login"
            onClick={() => setMobileMenuOpen(false)}
            className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] hover:brightness-105 rounded-lg transition-all whitespace-nowrap shrink-0 shadow-sm shadow-orange-500/25"
          >
            Login
          </Link> */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden w-9 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-stone-200 flex items-center justify-center cursor-pointer transition-colors"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation menu"
          className="md:hidden border-t border-white/10 bg-[#1B1A1D] px-4 py-3 space-y-1"
        >
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`block px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--tc-primary)]/15 text-[var(--tc-primary)]'
                    : 'text-stone-200 hover:bg-white/5 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setScannerOpen(true);
            }}
            className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold text-left text-stone-200 hover:bg-white/5 hover:text-white flex items-center gap-2 cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-[var(--tc-primary)]" />
            <span>Scan Table QR</span>
          </button>
          {demoNavEnabled && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openDemoEnquiry({ source: 'navbar_mobile' });
              }}
              className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold text-left text-white bg-[var(--tc-primary)] hover:brightness-110 flex items-center gap-2 cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>{demoCtaText}</span>
            </button>
          )}
          <div className="pt-2 mt-2 border-t border-white/10 grid grid-cols-2 gap-2">
            <Link
              to="/vendor/login"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-xl bg-white/10 text-stone-200 text-xs font-semibold text-center"
            >
              Vendor Login
            </Link>
            <Link
              to="/admin/login"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-xl bg-white/10 text-stone-200 text-xs font-semibold text-center"
            >
              Super Admin
            </Link>
          </div>
        </nav>
      )}
      {scannerOpen && (
        <Suspense fallback={null}>
          <QrScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} />
        </Suspense>
      )}
    </header>
  );
}

export function PublicWebsiteFooter() {
  const { platform, saasPublic } = usePlatform();
  const { openDemoEnquiry } = useDemoEnquiry();
  const demoFooterEnabled = useDemoCtaEnabled('footer');
  const demoCtaText = saasPublic?.landing.demoCtaText || 'Get Free Demo';

  return (
    <footer className="bg-[#141416] text-stone-300 py-10 sm:py-12 mb-14 md:mb-0 overflow-x-clip w-full">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8 min-w-0">
        <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-8">
          {/* Col 1: Brand */}
          <div className="space-y-3 min-w-0">
            <div className="flex items-center gap-2.5">
              <BrandMark
                name={platform.companyName}
                logoUrl={platform.logoUrl}
                primaryColor={platform.primaryColor || '#F97316'}
                secondaryColor={platform.secondaryColor || '#EA580C'}
                size="sm"
              />
              <span className="font-display text-lg font-bold text-white truncate">
                {platform.companyName}
              </span>
            </div>
            <p className="text-xs text-stone-400 leading-relaxed max-w-xs">
              {platform.tagline}
            </p>
            {demoFooterEnabled && (
              <button
                type="button"
                onClick={() => openDemoEnquiry({ source: 'footer' })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--tc-primary)] hover:brightness-110 text-white text-xs font-bold cursor-pointer transition-all"
              >
                <CalendarCheck className="w-4 h-4" />
                {demoCtaText}
              </button>
            )}
          </div>

          {/* Col 2: Contact Us + Social */}
          <div className="space-y-2.5 text-xs min-w-0">
            <h3 className="font-display text-sm font-bold text-white">Contact Us</h3>
            <p className="flex items-center gap-2 text-stone-300">
              <Phone className="w-3.5 h-3.5 text-[var(--tc-primary)] shrink-0" />
              <span className="break-all">{platform.contactPhone}</span>
            </p>
            <p className="flex items-center gap-2 text-stone-300">
              <Mail className="w-3.5 h-3.5 text-[var(--tc-primary)] shrink-0" />
              <span className="break-all">{platform.contactEmail}</span>
            </p>
            {(platform.address || platform.location) && (
              <p className="flex items-start gap-2 text-stone-400">
                <MapPin className="w-3.5 h-3.5 text-[var(--tc-primary)] shrink-0 mt-0.5" />
                <span className="break-words">
                  {platform.address
                    ? `${platform.address}${platform.location ? `, ${platform.location}` : ''}`
                    : platform.location}
                </span>
              </p>
            )}

            <div className="flex items-center gap-2 pt-1.5">
              {platform.socialLinks.website && (
                <a
                  href={platform.socialLinks.website}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Website"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[var(--tc-primary)] text-stone-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Globe className="w-3.5 h-3.5" />
                </a>
              )}
              {platform.socialLinks.instagram && (
                <a
                  href={platform.socialLinks.instagram}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Instagram"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[var(--tc-primary)] text-stone-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Instagram className="w-3.5 h-3.5" />
                </a>
              )}
              {platform.socialLinks.twitter && (
                <a
                  href={platform.socialLinks.twitter}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Twitter"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[var(--tc-primary)] text-stone-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Twitter className="w-3.5 h-3.5" />
                </a>
              )}
              {platform.socialLinks.linkedin && (
                <a
                  href={platform.socialLinks.linkedin}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="LinkedIn"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[var(--tc-primary)] text-stone-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Linkedin className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Col 3: Quick Links */}
          <div className="space-y-2.5 text-xs min-w-0">
            <h3 className="font-display text-sm font-bold text-white">Quick Links</h3>
            <ul className="space-y-2 text-stone-300">
              <li>
                <Link to="/" className="hover:text-[var(--tc-primary)] transition-colors">
                  Home
                </Link>
              </li>
              <li>
                <Link to="/restaurants" className="hover:text-[var(--tc-primary)] transition-colors">
                  Restaurants
                </Link>
              </li>
              <li>
                <Link to="/offers" className="hover:text-[var(--tc-primary)] transition-colors">
                  Offers
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-[var(--tc-primary)] transition-colors">
                  About
                </Link>
              </li>
              {/* <li>
                <Link to="/vendor/login" className="hover:text-[var(--tc-primary)] transition-colors">
                  Vendor Login
                </Link>
              </li>
              <li>
                <Link to="/admin/login" className="hover:text-[var(--tc-primary)] transition-colors">
                  Super Admin Login
                </Link>
              </li> */}
            </ul>
          </div>
        </div>

        <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-stone-400">
          <p>
            &copy; {new Date().getFullYear()} {platform.companyName}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/vendor/login" className="hover:text-white">
              Vendor Portal
            </Link>
            <Link to="/admin/login" className="hover:text-white">
              Super Admin
            </Link>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-white">
              Sitemap
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function PublicMobileBottomNav() {
  const location = useLocation();

  const isRestaurants = location.pathname.startsWith('/restaurants');
  const isOffers = location.pathname.startsWith('/offers');
  const isAbout = location.pathname.startsWith('/about');

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 w-full max-w-full h-14 bg-white border-t border-stone-200 grid grid-cols-4 items-center px-2"
    >
      <Link
        to="/restaurants"
        className={`min-h-[44px] flex flex-col items-center justify-center ${
          isRestaurants || location.pathname === '/' ? 'text-[var(--tc-primary)]' : 'text-stone-600'
        }`}
      >
        <UtensilsCrossed className="w-4 h-4" />
        <span className="text-[10px] font-bold mt-0.5">Restaurants</span>
      </Link>
      <Link
        to="/offers"
        className={`min-h-[44px] flex flex-col items-center justify-center ${
          isOffers ? 'text-[var(--tc-primary)]' : 'text-stone-600'
        }`}
      >
        <Tag className="w-4 h-4" />
        <span className="text-[10px] font-medium mt-0.5">Offers</span>
      </Link>
      <Link
        to="/about"
        className={`min-h-[44px] flex flex-col items-center justify-center ${
          isAbout ? 'text-[var(--tc-primary)]' : 'text-stone-600'
        }`}
      >
        <Info className="w-4 h-4" />
        <span className="text-[10px] font-medium mt-0.5">About</span>
      </Link>
      <Link
        to="/vendor/login"
        className="min-h-[44px] flex flex-col items-center justify-center text-stone-600"
      >
        <Users className="w-4 h-4" />
        <span className="text-[10px] font-medium mt-0.5">Login</span>
      </Link>
    </nav>
  );
}
