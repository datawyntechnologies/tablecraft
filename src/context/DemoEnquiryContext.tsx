import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { DemoEnquiryModal, type DemoEnquiryRequest } from '../components/DemoEnquiryModal';
import { usePlatform } from './PlatformContext';

interface DemoEnquiryContextValue {
  openDemoEnquiry: (request?: DemoEnquiryRequest) => void;
  closeDemoEnquiry: () => void;
  isOpen: boolean;
}

const DemoEnquiryContext = createContext<DemoEnquiryContextValue>({
  openDemoEnquiry: () => {},
  closeDemoEnquiry: () => {},
  isOpen: false,
});

export function DemoEnquiryProvider({ children }: { children: React.ReactNode }) {
  const { saasPublic } = usePlatform();
  const [request, setRequest] = useState<DemoEnquiryRequest | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const openDemoEnquiry = useCallback((req?: DemoEnquiryRequest) => {
    setRequest(req || { source: 'landing_page' });
    setIsOpen(true);
  }, []);

  const closeDemoEnquiry = useCallback(() => {
    setIsOpen(false);
    setRequest(null);
  }, []);

  const value = useMemo(
    () => ({ openDemoEnquiry, closeDemoEnquiry, isOpen }),
    [openDemoEnquiry, closeDemoEnquiry, isOpen]
  );

  return (
    <DemoEnquiryContext.Provider value={value}>
      {children}
      <DemoEnquiryModal
        open={isOpen}
        request={request}
        plans={saasPublic?.plans || []}
        onClose={closeDemoEnquiry}
      />
    </DemoEnquiryContext.Provider>
  );
}

export function useDemoEnquiry(): DemoEnquiryContextValue {
  return useContext(DemoEnquiryContext);
}

/** True when the master demo CTA toggle and a specific placement are enabled. */
export function useDemoCtaEnabled(placement: keyof import('../shared/types').DemoCtaPlacements): boolean {
  const { saasPublic } = usePlatform();
  return Boolean(saasPublic?.pricing.showFreeDemoCta && saasPublic?.landing.demoCtaPlacements?.[placement]);
}
